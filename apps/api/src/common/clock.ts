import { Injectable } from '@nestjs/common';

/** Source of "now" for domain services; tests replace it to move time. */
@Injectable()
export class Clock {
  now(): Date {
    return new Date();
  }
}
