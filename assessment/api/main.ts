import 'reflect-metadata'
import { Body, CanActivate, Controller, Delete, ExecutionContext, Get, Headers, HttpCode, Injectable, Module, Param, ParseIntPipe, ParseUUIDPipe, Post, Req, Res, UnsupportedMediaTypeException, UseGuards } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import type { NextFunction, Request, Response } from 'express'
import { maxVoiceBytes } from '../shared/assessment'
import { Attempts } from './attempts'
import { config } from './config'
import { Database } from './database'
import { Invitations, isRecord } from './invitations'
import { limiter } from './limits'
import { Mailer } from './mailer'
import { Review, sessionHours } from './review'

const minute = 60_000
const cookieName = 'assessment_teacher'
const Id = () => Param('id', new ParseUUIDPipe({ version: '4' }))
const keyHeader = 'x-attempt-key'
const reportHeader = 'x-report-token'
const cookie = (request: Request) => request.headers.cookie?.split(';').map(part => part.trim().split('=')).find(([name]) => name === cookieName)?.[1]
const short = (value: unknown) => typeof value === 'string' ? value.slice(0, 64) : ''

/** Candidate routes. Each one needs the invitation token, the attempt key or the report token. */
@Controller('api')
class CandidateController {
  constructor(private readonly attempts: Attempts, private readonly invitations: Invitations) {}

  @Get('health')
  health() { return { status: 'ok' } }

  @Post('invitation')
  @HttpCode(200)
  invitation(@Body() body: unknown) {
    limiter.hit('invitation', 120, minute)
    return this.invitations.view(isRecord(body) ? body.token : undefined)
  }
  @Post('invitation/code')
  @HttpCode(204)
  code(@Body() body: unknown) {
    const input = isRecord(body) ? body : {}
    limiter.hit('code', 60, 60 * minute)
    limiter.hit('code:' + short(input.token), 5, 60 * minute)
    this.invitations.sendCode(input.token, input.email)
  }
  @Post('invitation/verify')
  @HttpCode(204)
  verify(@Body() body: unknown) {
    const input = isRecord(body) ? body : {}
    limiter.hit('verify:' + short(input.token), 20, 60 * minute)
    this.invitations.verify(input.token, input.code, input.email)
  }

  @Post('attempts')
  start(@Body() body: unknown) {
    limiter.hit('start', 60, minute)
    return this.attempts.start(body)
  }
  @Get('attempts/:id')
  attempt(@Id() id: string, @Headers(keyHeader) key?: string) { return this.attempts.get(id, key) }
  @Post('attempts/:id/answer')
  @HttpCode(200)
  answer(@Id() id: string, @Headers(keyHeader) key: string | undefined, @Body() body: unknown) {
    limiter.hit('answer:' + id, 60, minute)
    return this.attempts.answer(id, key, body)
  }
  @Post('attempts/:id/events')
  @HttpCode(204)
  event(@Id() id: string, @Headers(keyHeader) key: string | undefined, @Body() body: unknown) {
    limiter.hit('event:' + id, 60, minute)
    this.attempts.event(id, key, body)
  }
  @Post('attempts/:id/end')
  @HttpCode(200)
  end(@Id() id: string, @Headers(keyHeader) key?: string) { return this.attempts.end(id, key) }

  @Get('report')
  report(@Headers(reportHeader) token?: string) {
    limiter.hit('report', 120, minute)
    return this.attempts.report(token)
  }
  @Delete('report')
  @HttpCode(204)
  erase(@Headers(reportHeader) token?: string) {
    limiter.hit('report', 120, minute)
    this.attempts.erase(token)
  }
}

/**
 * The teacher role is an HttpOnly session cookie. SameSite does not separate two apps on different localhost ports,
 * so writes must also be JSON: another origin cannot send that without a CORS preflight, which this API never grants.
 */
@Injectable()
class TeacherGuard implements CanActivate {
  constructor(private readonly review: Review) {}
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request>()
    if (request.method !== 'GET' && !request.headers['content-type']?.startsWith('application/json')) throw new UnsupportedMediaTypeException()
    this.review.authorize(cookie(request))
    return true
  }
}

@Controller('api/teacher')
class SessionController {
  constructor(private readonly review: Review) {}
  @Post('session')
  @HttpCode(204)
  signIn(@Body() body: unknown, @Res({ passthrough: true }) response: Response) {
    limiter.hit('sign-in', 20, 5 * minute)
    response.cookie(cookieName, this.review.signIn(isRecord(body) ? body.key : undefined), { ...cookieOptions, maxAge: sessionHours * 60 * minute })
    limiter.forgive('sign-in')
  }
  @Delete('session')
  @HttpCode(204)
  signOut(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    this.review.signOut(cookie(request))
    response.clearCookie(cookieName, cookieOptions)
  }
}
const cookieOptions = { httpOnly: true, sameSite: 'strict', secure: config.secureCookie, path: '/' } as const

@Controller('api/teacher')
@UseGuards(TeacherGuard)
class TeacherController {
  constructor(private readonly review: Review, private readonly attempts: Attempts, private readonly invitations: Invitations) {}

  @Get('overview')
  overview() { return { attempts: this.review.attempts(), invitations: this.invitations.list(), mail: this.review.mailStatus() } }

  @Post('invitations')
  invite(@Body() body: unknown) { return this.invitations.create(body) }
  @Post('invitations/:id/resend')
  @HttpCode(200)
  resend(@Id() id: string, @Body() body: unknown) { return this.invitations.resend(id, isRecord(body) && body.send === true) }
  @Post('invitations/:id/revoke')
  @HttpCode(204)
  revoke(@Id() id: string) {
    const attempt = this.invitations.revoke(id)
    if (attempt) this.attempts.cancel(attempt)
  }

  @Get('attempts/:id')
  detail(@Id() id: string) { return this.review.detail(id) }
  @Get('attempts/:id/audio/:position')
  audio(@Id() id: string, @Param('position', ParseIntPipe) position: number, @Res() response: Response) {
    const { mime, bytes } = this.review.recording(id, position)
    response.type(mime).send(bytes)
  }
  @Post('attempts/:id/regrade')
  @HttpCode(204)
  regrade(@Id() id: string) {
    this.review.assertFinished(id)
    this.attempts.regrade(id)
  }
  @Delete('attempts/:id')
  @HttpCode(204)
  remove(@Id() id: string) {
    this.review.assertFinished(id)
    this.attempts.remove(id)
  }

  @Get('events/:event/photo')
  photo(@Param('event', ParseIntPipe) event: number, @Res() response: Response) { response.type('image/jpeg').send(this.review.photo(event)) }
  @Post('events/:event')
  @HttpCode(204)
  decide(@Param('event', ParseIntPipe) event: number, @Body() body: unknown) { this.review.decide(event, isRecord(body) ? body.decision : undefined) }

  @Get('items')
  items() { return this.review.items() }
  @Post('items')
  generate(@Body() body: unknown) {
    limiter.hit('generate', 20, 10 * minute)
    return this.review.generate(body)
  }
  @Post('items/:item')
  @HttpCode(204)
  decideItem(@Param('item') item: string, @Body() body: unknown) { this.review.decideItem(item, isRecord(body) ? body.status : undefined) }
}

@Module({
  controllers: [CandidateController, SessionController, TeacherController],
  providers: [Database, Mailer, Invitations, Attempts, Review, TeacherGuard],
})
class AppModule {}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule)
  app.disable('x-powered-by')
  app.useBodyParser('json', { limit: Math.ceil(maxVoiceBytes * 4 / 3) + 10_000, inflate: false })
  app.use((_request: Request, response: Response, next: NextFunction) => {
    response.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'" })
    next()
  })
  app.enableShutdownHooks()
  await app.listen(Number(process.env.ASSESSMENT_API_PORT || 3101), process.env.ASSESSMENT_BIND || '127.0.0.1')
}

void bootstrap()
