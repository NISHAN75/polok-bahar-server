import { FOLDERS } from '../config/cloudinary.js';
import { Category } from '../models/Category.js';
import { Customer } from '../models/Customer.js';
import { Employee } from '../models/Employee.js';
import { Setting } from '../models/Setting.js';
import { Supplier } from '../models/Supplier.js';
import { User } from '../models/User.js';
import { setImage } from '../services/image.service.js';
import { historyEntry } from '../services/settings.service.js';
import { AppError } from '../utils/AppError.js';

export async function categoryImage(req, res) {
  const image = await setImage({ Model: Category, id: req.params.id, field: 'image', folder: FOLDERS.categories, buffer: req.file?.buffer, extra: { updatedBy: req.user._id } });
  res.json({ success: true, image });
}

export async function customerPhoto(req, res) {
  const photo = await setImage({ Model: Customer, id: req.params.id, field: 'photo', folder: FOLDERS.customers, buffer: req.file?.buffer, extra: { updatedBy: req.user._id } });
  res.json({ success: true, photo });
}

export async function employeePhoto(req, res) {
  const photo = await setImage({ Model: Employee, id: req.params.id, field: 'photo', folder: FOLDERS.employees, buffer: req.file?.buffer, extra: { updatedBy: req.user._id } });
  res.json({ success: true, photo });
}

export async function shopLogo(req, res) {
  const logo = await setImage({ Model: Setting, id: req.params.id, field: 'logo', folder: FOLDERS.shop, buffer: req.file?.buffer, extra: { $push: historyEntry('general', ['logo'], req.user._id) } });
  res.json({ success: true, logo });
}

export async function supplierImage(req, res) {
  const image = await setImage({ Model: Supplier, id: req.params.id, field: 'image', folder: FOLDERS.suppliers, buffer: req.file?.buffer });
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