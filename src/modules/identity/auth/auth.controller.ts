import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service.js';
import { loginSchema, type LoginDto } from './dto/login.dto.js';

@Public()
@Throttle({ default: { limit: 10, ttl: 60_000 } })
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('signUp')
  signUp() {
    this.auth.signUp();
  }

  @Post('logIn')
  @HttpCode(200)
  async logIn(@Body({ schema: loginSchema }) body: LoginDto) {
    const { user, token } = await this.auth.logIn(body.email, body.password);
    return { message: 'Logged in successfully', data: user, token };
  }
}
