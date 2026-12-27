import { v2 as cloudinary } from 'cloudinary';
import { AppError } from '../utils/AppError.js';

export const FOLDERS = { categories: 'polok-bahar/categories', users: 'polok-bahar/users', products: 'polok-bahar/products', customers: 'polok-bahar/customers', pawns: 'polok-bahar/pawns', suppliers: 'polok-bahar/suppliers', employees: 'polok-bahar/employees', shop: 'polok-bahar/shop' };

export function getCloudinary() {
  const { CLOUDINARY_CLOUD_NAME: cloud_name, CLOUDINARY_API_KEY: api_key, CLOUDINARY_API_SECRET: api_secret } = process.env;
  if (!cloud_name || !api_key || !api_secret) throw new AppError(503, 'Image upload is not configured');
  cloudinary.config({ cloud_name, api_key, api_secret, secure: true });
  return cloudinary;
}