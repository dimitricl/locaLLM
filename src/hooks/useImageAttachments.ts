import { useState } from "react";

const MAX_IMAGES = 4;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result);
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.onerror = () => reject(new Error(`Impossible de lire ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export const isImageFile = (file: File) => file.type.startsWith("image/");

/** Images attached to the next message (base64 without the data-URL prefix). */
export function useImageAttachments(setError: (message: string) => void) {
  const [images, setImages] = useState<string[]>([]);

  async function addImageFiles(files: File[]) {
    const accepted: string[] = [];
    for (const file of files.filter(isImageFile)) {
      if (images.length + accepted.length >= MAX_IMAGES) {
        setError(`Maximum ${MAX_IMAGES} images par message.`);
        break;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        setError(`${file.name} : image supérieure à 8 Mio.`);
        continue;
      }
      try {
        accepted.push(await toBase64(file));
      } catch (error) {
        setError(String(error));
      }
    }
    if (accepted.length) setImages((current) => [...current, ...accepted]);
  }

  return {
    images,
    addImageFiles,
    removeImage: (index: number) => setImages((current) => current.filter((_, i) => i !== index)),
    clearImages: () => setImages([]),
  };
}
