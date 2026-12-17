import Busboy from "busboy";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, unlink } from "node:fs/promises";
import { basename, join } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Request } from "express";
import { ulid } from "ulid";
import { MAX_ATTACHMENT_SIZE_BYTES } from "@veritygate/domain";

export class UploadError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface StoredUpload {
  fileName: string;
  contentType: string;
  sizeBytes: number;
  storageKey: string;
  storagePath: string;
}

function cleanFileName(fileName: string): string {
  const normalized = basename(fileName.replaceAll("\\", "/")).trim();
  return normalized || "attachment";
}

export async function storeMultipartFile(req: Request, directory: string): Promise<StoredUpload> {
  await mkdir(directory, { recursive: true });

  return new Promise<StoredUpload>((resolve, reject) => {
    const busboy = Busboy({ headers: req.headers, limits: { fileSize: MAX_ATTACHMENT_SIZE_BYTES, files: 1 } });
    const storageKey = ulid();
    const storagePath = join(directory, storageKey);
    let fileName = "";
    let contentType = "application/octet-stream";
    let sizeBytes = 0;
    let sawFile = false;
    let hitLimit = false;
    let writePromise: Promise<void> | null = null;
    let settled = false;

    const cleanup = async () => {
      await unlink(storagePath).catch(() => undefined);
    };
    const fail = (error: UploadError) => {
      if (settled) return;
      settled = true;
      void cleanup().finally(() => reject(error));
    };

    busboy.on("file", (_fieldName, file, info) => {
      if (sawFile) {
        file.resume();
        return;
      }
      sawFile = true;
      fileName = cleanFileName(info.filename);
      contentType = info.mimeType || contentType;
      file.on("data", (chunk: Buffer) => {
        sizeBytes += chunk.length;
      });
      file.on("limit", () => {
        hitLimit = true;
      });
      writePromise = pipeline(file, createWriteStream(storagePath)).then(() => undefined);
    });

    busboy.on("error", () => fail(new UploadError(400, "The upload could not be read.")));
    busboy.on("filesLimit", () => fail(new UploadError(400, "Upload exactly one file.")));
    busboy.on("finish", () => {
      void (async () => {
        try {
          if (writePromise) await writePromise;
        } catch {
          fail(new UploadError(400, "The upload could not be stored."));
          return;
        }
        if (!sawFile) {
          fail(new UploadError(400, "Choose a file to upload."));
          return;
        }
        if (hitLimit || sizeBytes > MAX_ATTACHMENT_SIZE_BYTES) {
          fail(new UploadError(413, "Files are limited to 20 MB."));
          return;
        }
        if (sizeBytes === 0) {
          fail(new UploadError(400, "Empty files are not accepted."));
          return;
        }
        if (settled) return;
        settled = true;
        resolve({ fileName, contentType, sizeBytes, storageKey, storagePath });
      })();
    });

    req.pipe(busboy);
  });
}

function signingSecret(): Buffer {
  const configured = process.env.ATTACHMENT_SIGNING_SECRET;
  if (configured) return createHash("sha256").update(configured).digest();
  const globalKey = "__veritygateAttachmentSecret";
  const holder = globalThis as unknown as Record<string, Buffer | undefined>;
  if (!holder[globalKey]) holder[globalKey] = randomBytes(32);
  return holder[globalKey] as Buffer;
}

function signatureFor(attachmentId: string, actorId: string, expires: number): string {
  return createHmac("sha256", signingSecret()).update(`${attachmentId}.${actorId}.${expires}`).digest("base64url");
}

export function signedAttachmentPath(attachmentId: string, actorId: string, ttlMs = 3 * 60 * 1000): string {
  const expires = Date.now() + ttlMs;
  const signature = signatureFor(attachmentId, actorId, expires);
  return `/api/attachments/${encodeURIComponent(attachmentId)}/download?expires=${expires}&signature=${encodeURIComponent(signature)}`;
}

export function verifyAttachmentSignature(
  attachmentId: string,
  actorId: string,
  expiresRaw: unknown,
  signatureRaw: unknown
): "ok" | "expired" | "invalid" {
  const expires = Number(expiresRaw);
  const signature = typeof signatureRaw === "string" ? signatureRaw : "";
  if (!Number.isFinite(expires) || !signature) return "invalid";
  const expected = signatureFor(attachmentId, actorId, expires);
  const expectedBuffer = Buffer.from(expected);
  const actualBuffer = Buffer.from(signature);
  if (expectedBuffer.length !== actualBuffer.length || !timingSafeEqual(expectedBuffer, actualBuffer)) return "invalid";
  return expires < Date.now() ? "expired" : "ok";
}

export function attachmentPath(directory: string, storageKey: string): string | null {
  if (!/^[0-9A-HJKMNP-TV-Z]{26}$/.test(storageKey)) return null;
  return join(directory, storageKey);
}

export async function removeStoredAttachment(directory: string, storageKey: string): Promise<void> {
  const path = attachmentPath(directory, storageKey);
  if (!path) return;
  await unlink(path).catch(() => undefined);
}
