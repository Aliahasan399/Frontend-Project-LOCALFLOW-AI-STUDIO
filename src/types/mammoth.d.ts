/**
 * Mammoth ships a browser bundle without TypeScript declarations. The surface
 * we use is tiny, so a narrow local declaration is more honest than an `any`
 * module shim.
 */
declare module 'mammoth/mammoth.browser.js' {
  export interface MammothMessage {
    type: string;
    message: string;
  }

  export interface MammothResult {
    value: string;
    messages: MammothMessage[];
  }

  export function convertToHtml(input: { arrayBuffer: ArrayBuffer }): Promise<MammothResult>;
  export function convertToMarkdown(input: { arrayBuffer: ArrayBuffer }): Promise<MammothResult>;
  export function extractRawText(input: { arrayBuffer: ArrayBuffer }): Promise<MammothResult>;
}
