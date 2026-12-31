"use client";

// Uploads a file directly to Supabase Storage from the browser and returns
// its public URL (or, for a private bucket, its storage path). Requires a Storage bucket to exist (see SETUP.md for the
// bucket + RLS policy this needs) — this component doesn't create the bucket.
//
// Pictures are shrunk in the browser first (lib/image-compress.ts), so storage and bandwidth stay
// small, and anything still over the size limit is refused with a clear message.
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { PRESETS, compressImage, presetForBucket, safeFileName, type ImagePreset } from "@/lib/image-compress";

const MAX_BYTES = 10 * 1024 * 1024; // pictures and documents, after shrinking
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const mb = (bytes: number) => (bytes / (1024 * 1024)).toFixed(1);

// 0 when the browser can't read the length, so an unusual file isn't blocked (the size limit still applies).
function videoSeconds(file: File) {
  return new Promise<number>((resolve) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    const done = (seconds: number) => { URL.revokeObjectURL(url); resolve(Number.isFinite(seconds) ? seconds : 0); };
    video.preload = "metadata";
    video.onloadedmetadata = () => done(video.duration);
    video.onerror = () => done(0);
    video.src = url;
  });
}

interface FileUploadProps {
  bucket: string;
  pathPrefix: string; // e.g. "payment-proofs" or "banners"
  onUploaded: (publicUrl: string) => void;
  label: string;
  accept?: string;
  // Private buckets have no public URL: the component then returns the
  // storage PATH instead (used for ID documents, which only admins may view
  // through short-lived signed URLs).
  isPrivate?: boolean;
  // With a private bucket: put the file in the signed-in user's own folder
  // (`<user id>/<pathPrefix>/<random>.<ext>`), which is what the bucket's upload policy requires.
  ownerFolder?: boolean;
  // How hard pictures are shrunk. Defaults by bucket: payment proofs and ID documents get their
  // own gentler presets, everything else is "photo". Use "avatar" for profile photos and "logo"
  // for logos / game art (crisper, keeps transparency).
  preset?: ImagePreset;
  // Videos longer than this are refused. Checked in the browser only.
  maxVideoSeconds?: number;
}

export default function FileUpload({
  bucket,
  pathPrefix,
  onUploaded,
  label,
  accept = "image/*",
  isPrivate = false,
  ownerFolder = false,
  preset,
  maxVideoSeconds,
}: FileUploadProps) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const supabase = createClient();

  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0];
    e.target.value = ""; // lets the same file be chosen again after an error
    if (!picked) return;

    setUploading(true);
    setError(null);
    setFileName(picked.name);

    if (maxVideoSeconds && picked.type.startsWith("video/") && (await videoSeconds(picked)) > maxVideoSeconds) {
      setError(`That video is too long. The limit is ${maxVideoSeconds / 60} minutes.`);
      setUploading(false);
      return;
    }

    const file = picked.type.startsWith("image/")
      ? await compressImage(picked, PRESETS[preset ?? presetForBucket(bucket)])
      : picked;
    const limit = file.type.startsWith("video/") ? MAX_VIDEO_BYTES : MAX_BYTES;
    if (file.size > limit) {
      setError(`That file is too large (${mb(file.size)} MB). The limit is ${mb(limit)} MB.`);
      setUploading(false);
      return;
    }

    // Private uploads keep only a safe extension — the original file name
    // (which may contain a person's name) never lands in storage.
    const ext = (file.name.split(".").pop() ?? "jpg").replace(/[^a-zA-Z0-9]/g, "").toLowerCase().slice(0, 5) || "jpg";
    let folder = pathPrefix;
    if (isPrivate && ownerFolder) {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) {
        setError("Please sign in again to upload.");
        setUploading(false);
        return;
      }
      folder = `${auth.user.id}/${pathPrefix}`;
    }
    const path = isPrivate
      ? `${folder}/${crypto.randomUUID()}.${ext}`
      : `${pathPrefix}/${crypto.randomUUID()}-${safeFileName(file.name)}`;

    // Public files get a random name and never change, so browsers and the CDN may keep them for a
    // year (far less repeat bandwidth). Private files are checked on every view and cached briefly.
    const { error: uploadError } = await supabase.storage
      .from(bucket)
      .upload(path, file, { cacheControl: isPrivate ? "3600" : "31536000", contentType: file.type || undefined });

    if (uploadError) {
      setError(uploadError.message);
      setUploading(false);
      return;
    }

    if (isPrivate) {
      onUploaded(path);
    } else {
      const { data } = supabase.storage.from(bucket).getPublicUrl(path);
      onUploaded(data.publicUrl);
    }
    setUploading(false);
  }

  // A thrown error (compression, network) must not leave the box stuck on "Uploading...".
  async function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    try {
      await upload(e);
    } catch {
      setError("The upload didn't finish. Please try again.");
      setUploading(false);
    }
  }

  return (
    <div>
      <label className="border border-dashed border-bk-border p-3 flex flex-col items-center justify-center text-center cursor-pointer hover:border-bk-gold-light transition-colors">
        <span className="font-sans text-[11px] text-bk-muted uppercase tracking-[0.5px] mb-1">
          {uploading ? "Uploading..." : error ? "Upload failed. Tap to try again" : fileName ? `✓ ${fileName} attached. Tap to change` : label}
        </span>
        <input
          type="file"
          accept={accept}
          onChange={handleChange}
          disabled={uploading}
          className="hidden"
        />
      </label>
      {error && (
        <p className="text-bk-live text-[11px] font-sans mt-1">{error}</p>
      )}
    </div>
  );
}
