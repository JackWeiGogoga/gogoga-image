/** UTIF.js（TIFF 解码）只用到的几个接口 */
declare module "utif" {
  namespace UTIF {
    interface IFD {
      width: number;
      height: number;
      [k: string]: unknown;
    }
  }
  const UTIF: {
    decode(buf: ArrayBuffer): UTIF.IFD[];
    decodeImage(buf: ArrayBuffer, ifd: UTIF.IFD): void;
    toRGBA8(ifd: UTIF.IFD): Uint8Array;
  };
  export default UTIF;
}
