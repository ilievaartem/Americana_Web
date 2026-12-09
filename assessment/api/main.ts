import 'reflect-metadata'
import { Body, Controller, Get, Header, Module, Param, ParseUUIDPipe, Post } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { AssessmentService } from './assessment.service'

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
}

@Module({ controllers: [AssessmentController], providers: [AssessmentService] })
class AppModule {}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule)
  app.useBodyParser('json', { limit: '1.4mb', inflate: false })
  app.enableShutdownHooks()
  await app.listen(Number(process.env.ASSESSMENT_API_PORT || 3101), process.env.ASSESSMENT_BIND || '127.0.0.1')
}

void bootstrap()
