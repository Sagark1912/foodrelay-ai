import QRCode from "qrcode";
import { useEffect, useState } from "react";

export function Qr({ text, size = 168, label }: { text: string; size?: number; label: string }) {
  const [svg, setSvg] = useState("");
  useEffect(() => { QRCode.toString(text, { type: "svg", margin: 1, color: { dark: "#17191c", light: "#ffffff" } }).then(setSvg); }, [text]);
  return <div role="img" aria-label={label} style={{ width: size, height: size }} className="shrink-0 overflow-hidden rounded bg-white [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />;
}
