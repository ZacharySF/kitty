/** A chosen file as base64, for a JSON request. */
export async function read64(file: Blob): Promise<string> {
  const url = await new Promise<string>((done, refuse) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.onerror = () => refuse(reader.error ?? new Error("The file could not be read"));
    reader.readAsDataURL(file);
  });
  return url.slice(url.indexOf(",") + 1);
}
