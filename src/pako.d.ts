declare module 'pako' {
  const pako: {
    gzip(data: string, options?: { level: number }): Uint8Array;
    ungzip(data: Uint8Array, options: { to: 'string' }): string;
  };
  export default pako;
}
