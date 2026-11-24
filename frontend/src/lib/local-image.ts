const acceptedTypes = ["image/jpeg", "image/png", "image/webp"];
export const localImageAccept = acceptedTypes.join(",");

export async function prepareLocalImage(file: File, sizes: readonly number[], maxDataUrlLength: number) {
  if (!acceptedTypes.includes(file.type) || file.size === 0) {
    throw new Error("Choose a JPG, PNG, or WebP image.");
  }
  if (file.size > 15 * 1024 * 1024) throw new Error("Choose an image under 15 MB.");

  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image preview is unavailable in this browser.");
    for (const size of sizes) {
      const scale = Math.min(1, size / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const result = canvas.toDataURL("image/webp", .82);
      if (result.startsWith("data:image/") && result.length <= maxDataUrlLength) return result;
    }
    throw new Error("This image is too large to save in the demo. Try a smaller image.");
  } finally {
    URL.revokeObjectURL(source);
  }
}
