/**
 * Quick hardware probe: confirms which browser Playwright can drive in headed
 * mode, whether WebGPU yields a real GPU adapter on this machine, and whether
 * --disable-features=WebGPU removes navigator.gpu (backend separation for the
 * controlled WASM benchmark).
 *
 * Usage: node scripts/probe-webgpu.mjs
 */
import { chromium } from '@playwright/test';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');

const server = http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end('<!doctype html><html><body><h1>probe</h1></body></html>');
});
await new Promise((resolve) => server.listen(4399, resolve));

const profileRoot = path.join(projectRoot, '.probe-tmp');
fs.mkdirSync(profileRoot, { recursive: true });

async function probe(label, args) {
  for (const channel of ['chrome', 'msedge', undefined]) {
    const profileDir = path.join(profileRoot, `${label === 'DEFAULT' ? 'default' : 'nowebgpu'}-${channel ?? 'bundled'}`);
    let context;
    try {
      context = await chromium.launchPersistentContext(profileDir, {
        headless: false,
        args,
        ...(channel ? { channel } : {}),
        viewport: { width: 900, height: 640 },
      });
    } catch (error) {
      console.log(`${label}: ${channel ?? 'bundled'} unavailable (${String(error).split('\n')[0].slice(0, 100)})`);
      continue;
    }

    const page = await context.newPage();
    await page.goto('http://localhost:4399/');
    const info = await page.evaluate(async () => {
      const out = {
        gpuApiExposed: 'gpu' in navigator,
        secureContext: window.isSecureContext,
        adapter: null,
      };
      try {
        if (navigator.gpu) {
          const adapter = await navigator.gpu.requestAdapter();
          if (adapter) {
            const meta = adapter.info ?? null;
            out.adapter = {
              available: true,
              isFallbackAdapter: adapter.isFallbackAdapter ?? null,
              vendor: meta?.vendor ?? null,
              architecture: meta?.architecture ?? null,
              description: meta?.description ?? null,
            };
            // Deeper check: an adapter is not proof of execution; a device is.
            try {
              const device = await adapter.requestDevice();
              out.deviceOk = Boolean(device);
            } catch (error) {
              out.deviceError = String(error).slice(0, 160);
            }
          } else {
            out.adapter = { available: false };
          }
        }
      } catch (error) {
        out.adapterError = String(error).slice(0, 160);
      }

      // Backend-separation mechanism for the WASM benchmark: can the main
      // thread remove the API so the app deterministically selects 'wasm'?
      try {
        const descriptor = Object.getOwnPropertyDescriptor(Navigator.prototype, 'gpu');
        out.deleteTest = {
          configurable: descriptor?.configurable ?? null,
          gpuInBefore: 'gpu' in navigator,
        };
        delete Navigator.prototype.gpu;
        out.deleteTest.gpuInAfter = 'gpu' in navigator;
        out.deleteTest.navigatorGpuAfter = typeof navigator.gpu;
      } catch (error) {
        out.deleteTest = { error: String(error).slice(0, 120) };
      }
      return out;
    });

    console.log(`${label} [${channel ?? 'bundled'}]: ${JSON.stringify(info)}`);
    await context.close();
    fs.rmSync(profileDir, { recursive: true, force: true });
    return;
  }
  console.log(`${label}: NO BROWSER AVAILABLE`);
}

await probe('DEFAULT', []);
await probe('WEBGPU-DISABLED', ['--disable-features=WebGPU']);

fs.rmSync(profileRoot, { recursive: true, force: true });
server.close();
console.log('PROBE DONE');