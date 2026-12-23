import { test } from './app';

for (let i = 1; i <= 20; i++) test(`starts every time, ${i} of 20`, async ({ start }) => { await start(); });
