import { NextResponse } from 'next/server';

export const json = (data, status = 200) => NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

export const isCron = (req) => {
  const s = process.env.CRON_SECRET;
  if (!s) return false;
  const h = req.headers.get('authorization') || '';
  const k = new URL(req.url).searchParams.get('key');
  return h === `Bearer ${s}` || k === s;
};

export const isTest = (req) => !!process.env.TEST_SECRET && req.headers.get('x-test-secret') === process.env.TEST_SECRET;
