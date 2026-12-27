import { getCloudinary } from '../config/cloudinary.js';
import { Category } from '../models/Category.js';
import { Customer } from '../models/Customer.js';
import { Employee } from '../models/Employee.js';
import { Pawn } from '../models/Pawn.js';
import { Product } from '../models/Product.js';
import { Supplier } from '../models/Supplier.js';
import { User } from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { logger } from '../utils/logger.js';

export function uploadImage(buffer, folder) {
  const cloudinary = getCloudinary();
  return new Promise((resolve, reject) => {
    const fail = (error) => {
      logger.error(`Cloudinary upload failed (${error?.http_code ?? 'network'})`);
      reject(new AppError(502, 'Image upload failed. Try again.'));
    };
    cloudinary.uploader
      .upload_stream({ folder, resource_type: 'image', allowed_formats: ['jpg', 'png', 'webp'], timeout: 30000 },
        (error, result) => (error ? fail(error) : resolve({ url: result.secure_url, publicId: result.public_id })))
      .end(buffer);
  });
}

// Never throws: a failed cleanup must not undo a saved change.
export async function releaseImage(publicId) {
  if (!publicId) return;
  try {
    if (await Product.exists({ 'images.publicId': publicId })) return;
    if (await Category.exists({ imagePublicId: publicId }) || await User.exists({ avatarPublicId: publicId })) return;
    if (await Customer.exists({ photoPublicId: publicId })) return;
    if (await Employee.exists({ photoPublicId: publicId })) return;
    if (await Supplier.exists({ imagePublicId: publicId })) return;
    if (await Pawn.exists({ $or: [{ 'customer.photoPublicId': publicId }, { 'items.imagePublicId': publicId }] })) return;
    await getCloudinary().uploader.destroy(publicId, { invalidate: true });
  } catch {
    logger.error(`Cloudinary cleanup failed for ${publicId}`);
  }
}

// Uploads first, saves second, deletes the old file last.
export async function setImage({ Model, id, field, folder, buffer, extra = {} }) {
  if (!await Model.exists({ _id: id })) throw new AppError(404, 'Record not found');
  const next = buffer ? await uploadImage(buffer, folder) : { url: '', publicId: '' };
  let previous;
  try {
    // Returns the document as it was, so concurrent replacements clean up correctly.
    previous = await Model.findByIdAndUpdate(id, { [field]: next.url, [`${field}PublicId`]: next.publicId, ...extra }, { returnDocument: 'before' });
    if (!previous) throw new AppError(404, 'Record not found');
  } catch (error) {
    await releaseImage(next.publicId);
    throw error;
  }
  await releaseImage(previous.get(`${field}PublicId`));
  return next.url;
}