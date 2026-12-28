import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { appUrl } from "@/lib/config";

/** GET /api/qr?data=<url> — PNG QR code for checkout links (only Recurla URLs are encoded). */
export async function GET(req: NextRequest) {
  const data = req.nextUrl.searchParams.get("data") ?? "";
  const allowedPrefix = appUrl();
  let target = data;
  // Allow relative paths that belong to this app.
  if (target.startsWith("/")) target = `${allowedPrefix}${target}`;
  if (target.length > 500 || !(target.startsWith(allowedPrefix) || target.startsWith("http://localhost") || target.startsWith("https://recurla.com"))) {
    return NextResponse.json({ error: { code: "invalid_data", message: "Only Recurla checkout URLs can be encoded" } }, { status: 400 });
  }
  try {
    const png = await QRCode.toBuffer(target, {
      type: "png",
      margin: 1,
      width: 320,
      errorCorrectionLevel: "M",
      color: { dark: "#0B0D12", light: "#EDF0F7" },
    });
    return new NextResponse(new Uint8Array(png), {
      headers: { "content-type": "image/png", "cache-control": "public, max-age=3600" },
    });
  } catch {
    return NextResponse.json({ error: { code: "qr_failed", message: "Could not generate QR code" } }, { status: 500 });
  }
}
