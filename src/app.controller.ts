import { Controller, Get } from '@nestjs/common';
import { Public } from '@nestjs/authentication';

@Public()
@Controller()
export class AppController {
  @Get()
  welcome() {
    return { message: 'Welcome to Logistics System Back-End API' };
  }
}
