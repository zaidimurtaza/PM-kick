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
 * Issues a short-lived signed URL the browser uploads to directly. Posting the
 * bytes to our own API route caps uploads at the hosting platform's 4.5MB
 * request-body limit (FUNCTION_PAYLOAD_TOO_LARGE); a signed upload skips the
 * function entirely.
 * @param {string} orgId - Organization id
 * @param {string} storageKey - Object path within the org prefix
 * @returns {Promise<{path: string, token: string, bucket: string}>} Upload ticket
 */
export async function createSignedUpload(orgId: string, storageKey: string) {
  const supabase = await createAdminClient();
  const path = `${orgId}/${storageKey}`;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) throw new Error(error?.message ?? "Could not start upload");
  return { path, token: data.token, bucket: BUCKET };
}

/**
 * Size of an uploaded object, or null when nothing landed at that path. Used to
 * confirm a direct-to-storage upload actually completed before a file row is
 * written.
 * @param {string} path - Full storage path
 * @returns {Promise<number | null>} Byte size, or null when absent
 */
export async function getStorageObjectSize(path: string): Promise<number | null> {
  const supabase = await createAdminClient();
  const slash = path.lastIndexOf("/");
  const prefix = slash === -1 ? "" : path.slice(0, slash);
  const name = path.slice(slash + 1);
  const { data, error } = await supabase.storage.from(BUCKET).list(prefix, { search: name, limit: 100 });
  if (error || !data) return null;
  const match = data.find(o => o.name === name);
  if (!match) return null;
  return Number((match.metadata as { size?: number } | null)?.size ?? 0);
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
