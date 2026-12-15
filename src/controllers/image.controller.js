import { FOLDERS } from '../config/cloudinary.js';
import { Category } from '../models/Category.js';
import { User } from '../models/User.js';
import { setImage } from '../services/image.service.js';
import { AppError } from '../utils/AppError.js';

export async function categoryImage(req, res) {
  const image = await setImage({ Model: Category, id: req.params.id, field: 'image', folder: FOLDERS.categories, buffer: req.file?.buffer, extra: { updatedBy: req.user._id } });
  res.json({ success: true, image });
}

export async function avatar(req, res) {
  const id = req.params.id ?? req.user.id;
  if (!/^[a-f\d]{24}$/i.test(id)) throw new AppError(400, 'Invalid user id');
  // Only the owner may change the owner's picture.
  if (req.user.role !== 'owner' && id !== req.user.id && await User.exists({ _id: id, role: 'owner' })) throw new AppError(403, 'You do not have permission');
  const url = await setImage({ Model: User, id, field: 'avatar', folder: FOLDERS.users, buffer: req.file?.buffer });
  res.json({ success: true, avatar: url });
}