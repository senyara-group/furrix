import { PET_PHOTO_MAX_BYTES, PET_PHOTO_TYPES, type PetPhotoMime } from '../services/petPhotos';

/**
 * Préparation locale d'une photo choisie sur le web, avant tout envoi : lecture, orientation conservée,
 * réduction des grandes images. Rien ne quitte l'appareil ici ; aucun service de traitement externe.
 */
export const MAX_SIDE = 1600;
/** Au-delà, même une réduction ne vaut pas la lecture d'un fichier aussi lourd dans le navigateur. */
export const MAX_SOURCE_BYTES = 30 * 1024 * 1024;
const QUALITY = 0.85;

export type PreparedPhoto = { file: File; resized: boolean; width: number; height: number };
export class PhotoPreparationError extends Error {}

const allowed = (t: string): t is PetPhotoMime => Object.prototype.hasOwnProperty.call(PET_PHOTO_TYPES, t);

/** Ce navigateur sait-il lire et réencoder une image localement ? */
export function canPrepare() {
  return typeof createImageBitmap === 'function' && typeof document !== 'undefined'
    && typeof document.createElement('canvas').toBlob === 'function';
}

const encode = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, QUALITY));

export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  if (!allowed(file.type))
    throw new PhotoPreparationError('Format non pris en charge : choisis une photo JPEG, PNG ou WebP. Le HEIC n’est pas lu sur le web.');
  if (file.size <= 0) throw new PhotoPreparationError('Ce fichier est vide.');
  if (!canPrepare()) {
    // Sans lecture locale possible : seules les limites habituelles s'appliquent.
    if (file.size > PET_PHOTO_MAX_BYTES)
      throw new PhotoPreparationError('Photo trop lourde (5 Mo maximum), et ce navigateur ne peut pas la réduire.');
    return { file, resized: false, width: 0, height: 0 };
  }
  if (file.size > MAX_SOURCE_BYTES) throw new PhotoPreparationError('Ce fichier est trop lourd pour être préparé (30 Mo maximum).');
  let bitmap: ImageBitmap;
  try {
    // « from-image » : l'orientation enregistrée par l'appareil photo est appliquée.
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new PhotoPreparationError('Cette image est illisible ou abîmée. Choisis un autre fichier.');
  }
  try {
    const { width, height } = bitmap;
    if (!width || !height) throw new PhotoPreparationError('Cette image est illisible ou abîmée. Choisis un autre fichier.');
    const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
    if (scale === 1 && file.size <= PET_PHOTO_MAX_BYTES) return { file, resized: false, width, height };
    const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const context = canvas.getContext('2d');
    if (!context) throw new PhotoPreparationError('Ce navigateur ne peut pas réduire la photo. Choisis une image plus légère (5 Mo maximum).');
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, w, h);
    // Même format quand le navigateur sait l'écrire ; sinon JPEG, toujours accepté.
    let blob = await encode(canvas, file.type);
    if (!blob || blob.type !== file.type) blob = await encode(canvas, 'image/jpeg');
    if (!blob || !allowed(blob.type)) throw new PhotoPreparationError('La photo n’a pas pu être préparée. Choisis une autre image.');
    if (blob.size > PET_PHOTO_MAX_BYTES) throw new PhotoPreparationError('Même réduite, la photo dépasse 5 Mo. Choisis une autre image.');
    const name = file.name.replace(/\.[^.]*$/, '') + '.' + PET_PHOTO_TYPES[blob.type as PetPhotoMime];
    return { file: new File([blob], name, { type: blob.type }), resized: true, width: w, height: h };
  } finally {
    bitmap.close?.();
  }
}
