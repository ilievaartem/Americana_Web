import 'reflect-metadata'
import { Body, Controller, Delete, Get, Header, Headers, HttpCode, Module, Param, ParseUUIDPipe, Post } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { AssessmentService } from './assessment.service'
import { ReviewStore } from './review.store'

@Controller('api')
class AssessmentController {
  constructor(private readonly assessment: AssessmentService) {}

  @Get('health')
  health() {
    return { status: 'ok' }
  }

  @Post('attempts')
  @Header('Cache-Control', 'no-store')
  start(@Body() body: unknown) {
    return this.assessment.start(body)
  }

  @Post('attempts/:id/answer')
  @Header('Cache-Control', 'no-store')
  answer(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() body: unknown) {
    return this.assessment.answer(id, body)
  }

  @Post('attempts/:id/interrupt')
  @HttpCode(204)
  interrupt(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() body: unknown) {
    this.assessment.interrupt(id, body)
  }

  @Post('attempts/:id/events')
  @HttpCode(204)
  event(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() body: unknown) {
    this.assessment.event(id, body)
  }
}

@Controller('api/review')
class ReviewController {
  constructor(private readonly review: ReviewStore) {}

  @Post('invitations')
  @Header('Cache-Control', 'no-store')
  invite(@Headers('authorization') authorization: string | undefined, @Body() body: { candidate?: unknown }) {
    this.review.authorize(authorization)
    return this.review.invite(body?.candidate)
  }

  @Get('attempts')
  @Header('Cache-Control', 'no-store')
  list(@Headers('authorization') authorization?: string) {
    this.review.authorize(authorization)
    return this.review.list()
  }

  @Get('attempts/:id')
  @Header('Cache-Control', 'no-store')
  detail(@Headers('authorization') authorization: string | undefined, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    this.review.authorize(authorization)
    return this.review.detail(id)
  }

  @Delete('attempts/:id')
  @HttpCode(204)
  remove(@Headers('authorization') authorization: string | undefined, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    this.review.authorize(authorization)
    this.review.delete(id)
  }
}

@Module({ controllers: [AssessmentController, ReviewController], providers: [AssessmentService, ReviewStore] })
class AppModule {}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule)
  app.useBodyParser('json', { limit: '1.4mb', inflate: false })
  app.enableShutdownHooks()
  await app.listen(Number(process.env.ASSESSMENT_API_PORT || 3101), process.env.ASSESSMENT_BIND || '127.0.0.1')
}

void bootstrap()
