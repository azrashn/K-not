import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import type { Request, Response } from 'express';
import { Readable } from 'node:stream';
import { CurrentUser, Public } from '../auth/auth.decorators';
import { notFound } from '../common/errors';
import type { AuthUser } from '../common/request-context';
import { LessonVideosService, VOICE_CHOICES, type VoiceChoice } from './lesson-videos.service';
import { FILES, JOB_ID } from './signed';

class PageDto {
  @Matches(/^(pdf|file)_[A-Za-z0-9_-]{1,80}$/) material_id!: string;
  @IsInt() @Min(1) @Max(500) page!: number;
}

class CreateDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(3) @ArrayUnique((p: PageDto) => `${p.material_id}:${p.page}`)
  @ValidateNested({ each: true }) @Type(() => PageDto) pages!: PageDto[];
  @IsOptional() @IsString() @MaxLength(500) question?: string;
  @IsOptional() @IsIn(['tr', 'en']) lang?: 'tr' | 'en';
  @IsOptional() @IsString() @MaxLength(3000) answer_text?: string;
  /** A selected graph or drawing (base64 JPEG) the video should explain. */
  @IsOptional() @IsString() @MaxLength(235000) figure?: string;
  @IsOptional() @IsIn([...VOICE_CHOICES]) voice?: VoiceChoice;
}

class VoicePreviewDto {
  @IsIn([...VOICE_CHOICES]) voice!: VoiceChoice;
  @IsOptional() @IsIn(['tr', 'en']) lang?: 'tr' | 'en';
}

const MEDIA: Record<string, string> = { file: 'video/mp4', 'captions.vtt': 'text/vtt; charset=utf-8', 'chapters.vtt': 'text/vtt; charset=utf-8' };

@Controller('courses/:courseId/lesson-videos')
export class LessonVideosController {
  constructor(private readonly videos: LessonVideosService) {}

  @Get('status') status(@CurrentUser() u: AuthUser, @Param('courseId') c: string, @Query('lang') lang?: string) {
    return this.videos.status(u, c, lang === 'en' ? 'en' : 'tr');
  }

  @Get() list(@CurrentUser() u: AuthUser, @Param('courseId') c: string, @Query('material_id') m?: string, @Query('page') page?: string) {
    const p = page && /^\d{1,3}$/.test(page) ? Number(page) : undefined;
    return this.videos.list(u, c, m && /^(pdf|file)_[A-Za-z0-9_-]{1,80}$/.test(m) ? m : undefined, p);
  }

  @Post() @HttpCode(202)
  create(@CurrentUser() u: AuthUser, @Param('courseId') c: string, @Body() b: CreateDto) {
    return this.videos.create(u, c, b);
  }

  @Get(':jobId') get(@CurrentUser() u: AuthUser, @Param('courseId') c: string, @Param('jobId') id: string) {
    return this.videos.get(u, c, id);
  }

  /** V1d: about five seconds of a voice before asking for a video. */
  @Post('voice-preview') @HttpCode(200)
  voicePreview(@CurrentUser() u: AuthUser, @Param('courseId') c: string, @Body() b: VoicePreviewDto) {
    return this.videos.voicePreview(u, c, b.voice, b.lang ?? 'tr');
  }

  @Post(':jobId/retry') @HttpCode(202)
  retry(@CurrentUser() u: AuthUser, @Param('courseId') c: string, @Param('jobId') id: string) {
    return this.videos.retry(u, c, id);
  }

  @Get(':jobId/chapters') chapters(@CurrentUser() u: AuthUser, @Param('courseId') c: string, @Param('jobId') id: string) {
    return this.videos.chapters(u, c, id);
  }

  /** Public on purpose: `<video>` and `<track>` send no Authorization header; the signed URL (handed only to the owner) is the permission. */
  @Public() @Get(':jobId/:name')
  async media(@Param('jobId') job: string, @Param('name') name: string, @Query('exp') exp: unknown, @Query('sig') sig: unknown,
    @Req() req: Request, @Res() res: Response) {
    if (!JOB_ID.test(job) || !(FILES as readonly string[]).includes(name)) throw notFound('Video');
    const upstream = await this.videos.file(job, name, exp, sig, req.headers.range, req.ip || 'unknown');
    if (!upstream) throw notFound('Video');
    res.status(upstream.status);
    res.setHeader('Content-Type', MEDIA[name]);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('Accept-Ranges', 'bytes');
    for (const h of ['content-length', 'content-range']) {
      const v = upstream.headers.get(h);
      if (v) res.setHeader(h, v);
    }
    const stream = Readable.fromWeb(upstream.body as any);
    res.on('close', () => stream.destroy());
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  }
}
