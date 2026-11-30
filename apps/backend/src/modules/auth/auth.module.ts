import {
  Controller,
  createParamDecorator,
  Get,
  Global,
  Inject,
  Injectable,
  Module,
  Patch,
  SetMetadata,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { fromNodeHeaders } from 'better-auth/node';
import { eq } from 'drizzle-orm';
import type { Request } from 'express';
import { z } from 'zod';
import { text, ZBody } from '../../common/zod.js';
import { ENV, type Env } from '../../config/env.js';
import { DB, type Db } from '../../database/database.module.js';
import { merchants, type Merchant } from '../../database/schema.js';
import { AUTH, createAuth, type Auth } from './auth.js';

const PUBLIC = 'public-route';

/** Marks a route that needs no login. Every other route requires one. */
export const Public = () => SetMetadata(PUBLIC, true);

type MerchantRequest = Request & { merchant?: Merchant };

/** The signed-in merchant, taken from the session and nowhere else. */
export const CurrentMerchant = createParamDecorator(
  (_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<MerchantRequest>().merchant!,
);

@Injectable()
class MerchantGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(AUTH) private readonly auth: Auth,
    @Inject(DB) private readonly db: Db,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride(PUBLIC, [context.getHandler(), context.getClass()])) return true;
    const request = context.switchToHttp().getRequest<MerchantRequest>();
    const session = await this.auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
    if (!session) throw new UnauthorizedException('Sign in to continue.');
    request.merchant = await this.merchantFor(session.user);
    return true;
  }

  /** A merchant profile is created the first time its user makes a request. */
  private async merchantFor(user: { id: string; name: string }): Promise<Merchant> {
    const find = () => this.db.select().from(merchants).where(eq(merchants.userId, user.id));
    const [existing] = await find();
    if (existing) return existing;
    await this.db.insert(merchants).values({ userId: user.id, businessName: user.name }).onConflictDoNothing();
    return (await find())[0]!;
  }
}

const profile = z.object({ businessName: text(100) });

@Controller('me')
class MeController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get()
  me(@CurrentMerchant() merchant: Merchant) {
    return { id: merchant.id, businessName: merchant.businessName, network: 'testnet' };
  }

  @Patch()
  async rename(@CurrentMerchant() merchant: Merchant, @ZBody(profile) body: z.output<typeof profile>) {
    await this.db.update(merchants).set({ businessName: body.businessName }).where(eq(merchants.id, merchant.id));
    return { id: merchant.id, businessName: body.businessName, network: 'testnet' };
  }
}

@Global()
@Module({
  controllers: [MeController],
  providers: [
    { provide: AUTH, inject: [DB, ENV], useFactory: (db: Db, env: Env) => createAuth(db, env) },
    { provide: APP_GUARD, useClass: MerchantGuard },
  ],
  exports: [AUTH],
})
export class AuthModule {}
