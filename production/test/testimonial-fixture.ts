import { deflateSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { localBudgetSql } from '../scripts/local-intake-budget.mjs';
import type { MediaBucket } from '../src/testimonials.ts';
export const PHOTO_NOW = Date.UTC(2026,9,19,12);
export const STORY_ID = '00000000-0000-4000-8000-000000000001';
export function photoBudgets(now = PHOTO_NOW) {
  return localBudgetSql(now,0)+['media-r2-storage','media-r2-writes','media-r2-reads'].map((id,i) => `INSERT INTO usage_budgets(id,resource,window_start_at,window_end_at,measured_at,fresh_until_at,used,reserved,limit_units,backup_headroom,state,version) VALUES('${id}','${['r2-storage','r2-class-a','r2-class-b'][i]}',${now-1},${now+86400000},${now},${now+300000},0,0,${[6000000000,100,10000000][i]},${i === 0 ? 3000000000 : 0},'fresh',1);`).join('\n');
}
function chunk(type: string, data: Uint8Array) {
  const body = Buffer.concat([Buffer.from(type),data]); let c = 0xffffffff;
  for (const b of body) { c ^= b; for (let i=0;i<8;i++) c = c & 1 ? 0xedb88320 ^ c >>> 1 : c >>> 1; }
  const prefix=Buffer.alloc(4);prefix.writeUInt32BE(data.length);const suffix=Buffer.alloc(4);suffix.writeUInt32BE((c ^ 0xffffffff) >>> 0);
  return Buffer.concat([prefix,body,suffix]);
}
export function pngPhoto(width = 2,height = 2,padding = 0) {
  const header=Buffer.alloc(13);header.writeUInt32BE(width,0);header.writeUInt32BE(height,4);header[8]=8;header[9]=2;
  // Synthetic RGB image, fixed tiny pixel stream for dimension rejection tests.
  const pixels=Buffer.from([0,30,160,120,20,100,180,0,40,120,160,30,90,130]);
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),...(padding ? [chunk('tEXt',Buffer.concat([Buffer.from('Comment\0'),Buffer.alloc(padding,120)]))] : []),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}
export function jpegPhoto() { return readFileSync(new URL('../public/assets/lake-athens.jpg',import.meta.url)); }
export function paddedJpeg(target: number) {
  const image = jpegPhoto(); const comments: Buffer[]=[];let remaining=target-image.length;
  while (remaining >= 4) { const n=Math.min(remaining,65537);const segment=Buffer.alloc(n,120);segment[0]=255;segment[1]=254;segment.writeUInt16BE(n-2,2);comments.push(segment);remaining-=n; }
  return Buffer.concat([image.subarray(0,2),...comments,image.subarray(2)]);
}
export function memoryMedia() {
  const objects=new Map<string,Uint8Array>();let puts=0;let gets=0;let fail=false;
  const bucket = {
    put: async(key: string,value: Uint8Array) => { puts++;objects.set(key,new Uint8Array(value));if(fail)throw new Error('Unknown outcome after put');return {key}; },
    get: async(key: string) => { gets++;const bytes=objects.get(key);return bytes ? {size:bytes.length,body:bytes} : null; },
  } as unknown as MediaBucket;
  return {bucket,objects,puts:()=>puts,gets:()=>gets,fail:()=>{fail=true;}};
}
export function storyFields(operation = crypto.randomUUID(),version = 0) {
  return {operation,version:String(version),title:'Synthetic trip story',body:'Synthetic fixture: a quiet afternoon casting on the lake.',alt:'Synthetic colored squares used to test photo uploads',credit:'Synthetic test image created locally',visibility:'draft',permission:''};
}

/** Synthetic 2x2 CMYK JPEG generated locally with Pillow; no real subject. */
export function cmykPhoto() { return Buffer.from('/9j/7gAOQWRvYmUAZAAAAAAA/9sAQwAIBgYHBgUIBwcHCQkICgwUDQwLCwwZEhMPFB0aHx4dGhwcICQuJyAiLCMcHCg3KSwwMTQ0NB8nOT04MjwuMzQy/8AAFAgAAgACBEMRAE0RAFkRAEsRAP/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/aAA4EQwBNAFkASwAAPwCeva69Dr3+v//Z','base64'); }
