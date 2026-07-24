import { createAdminClient } from "@/utils/supabase/server";

const BUCKET = "pulse-files";

/**
 * Uploads bytes to Supabase Storage.
 * @param {string} orgId - Organization id
 * @param {string} storageKey - Object path
 * @param {Buffer} data - File bytes
 * @param {string} contentType - MIME type
 * @returns {Promise<string>} Storage key
 */
export async function uploadToStorage(orgId: string, storageKey: string, data: Buffer, contentType: string) {
  const supabase = await createAdminClient();
  const path = `${orgId}/${storageKey}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, data, {
    contentType,
    upsert: true,
  });
  if (error) throw new Error(error.message);
  return path;
}

/**
 * Downloads file bytes from storage.
 * @param {string} path - Full storage path
 * @returns {Promise<Buffer>} File data
 */
export async function downloadFromStorage(path: string): Promise<Buffer> {
  const supabase = await createAdminClient();
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  if (error || !data) throw new Error(error?.message ?? "Download failed");
  return Buffer.from(await data.arrayBuffer());
}

/**
 * Removes object from storage.
 * @param {string} path - Storage path
 */
export async function deleteFromStorage(path: string) {
  const supabase = await createAdminClient();
  await supabase.storage.from(BUCKET).remove([path]);
}

/**
 * Creates storage bucket if missing (run once on setup).
 */
export async function ensureStorageBucket() {
  const supabase = await createAdminClient();
  const { data: buckets } = await supabase.storage.listBuckets();
  if (!buckets?.some(b => b.name === BUCKET)) {
    await supabase.storage.createBucket(BUCKET, { public: false });
  }
}
