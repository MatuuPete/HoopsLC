/// <reference types="vite/client" />

/** mammoth's prebuilt browser bundle (the package's main entry needs Node). */
declare module 'mammoth/mammoth.browser.min.js' {
  interface ConversionResult {
    value: string
    messages: { type: string; message: string }[]
  }
  const mammoth: {
    convertToHtml(input: { arrayBuffer: ArrayBuffer }): Promise<ConversionResult>
  }
  export default mammoth
}
