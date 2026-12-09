import { Controller, Get } from '@nestjs/common';
import { Public } from '../common/context';
import { PrismaService } from '../prisma/prisma.service';

@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}
  @Public() @Get()
  async check() {
    await this.prisma.$queryRaw`SELECT 1`;
    return { status: 'ok', service: 'wholesaleos-api', time: new Date().toISOString() };
  }
}
