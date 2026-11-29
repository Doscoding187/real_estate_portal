/** Browser-side pixel size of an image file (null if it cannot be decoded). */
export function readImageSize(file: File): Promise<{ width: number; height: number } | null> {
  return new Promise(resolve => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    image.src = url;
  });
}

export const BILLBOARD_IMAGE_SPECS = {
  desktop: { ratio: 16 / 5, label: '1600 x 500 px (16:5)', minWidth: 1200 },
  mobile: { ratio: 4 / 5, label: '1080 x 1350 px (4:5)', minWidth: 720 },
} as const;

/** Client check: warn when the ratio is off by more than 2% (the server rejects beyond 5%). */
export function billboardRatioWarning(
  kind: 'desktop' | 'mobile',
  size: { width: number; height: number } | null,
): string | null {
  const spec = BILLBOARD_IMAGE_SPECS[kind];
  if (!size || size.width <= 0 || size.height <= 0) {
    return 'We could not read this image size. Check it is a standard JPEG, PNG or WebP.';
  }
  const ratio = size.width / size.height;
  if (Math.abs(ratio - spec.ratio) / spec.ratio > 0.02) {
    return `This image is ${size.width} x ${size.height} px. The ${kind} image should be ${spec.label}, or it will be cropped.`;
  }
  if (size.width < spec.minWidth) {
    return `This image is only ${size.width} px wide. Use at least ${spec.minWidth} px so it stays sharp.`;
  }
  return null;
}
