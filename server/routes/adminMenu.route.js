const express = require('express');
const router = express.Router();
const path = require('path');
const multer = require('multer');
const { Op } = require('sequelize');
const { MenuItem, MenuImage, Category } = require('../models');
const { protect, requireRole } = require('../middleware/auth');
const ApiResponse = require('../utils/ApiResponse');

// ─── Configure Multer for In-Memory Image Uploads (Persisted in PostgreSQL) ──
const storage = multer.memoryStorage();

const ALLOWED_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif']);
const ALLOWED_EXTS = /\.(jpeg|jpg|png|webp|gif)$/i;

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ALLOWED_MIMES.has(file.mimetype.toLowerCase()) && ALLOWED_EXTS.test(ext)) {
      cb(null, true);
    } else {
      const err = new Error('Only image files (jpg, png, webp, gif) are allowed. SVG is not permitted.');
      err.statusCode = 400;
      cb(err);
    }
  },
});

// Middleware: strictly protect and require admin role on all adminMenu routes
router.use(protect, requireRole('admin'));

async function saveUploadedMenuImage(file) {
  const saved = await MenuImage.create({
    mimeType: file.mimetype || 'image/jpeg',
    data: file.buffer,
    size: file.size || file.buffer.length,
  });
  return { id: saved.id, url: `/api/menu/images/${saved.id}` };
}

async function deleteOrphanedMenuImage(imageUrl) {
  if (!imageUrl || typeof imageUrl !== 'string') return;
  const match = imageUrl.match(/\/api\/menu\/images\/([0-9a-fA-F-]{36})/);
  if (!match) return;

  const uuid = match[1];
  const canonicalUrl = `/api/menu/images/${uuid}`;
  try {
    const count = await MenuItem.count({
      where: {
        [Op.or]: [{ imageUrl: canonicalUrl }, { image: canonicalUrl }],
      },
    });
    if (count === 0) {
      await MenuImage.destroy({ where: { id: uuid } }).catch(() => {});
    }
  } catch {
    // Non-fatal cleanup
  }
}

// @desc   Upload an image asset for menu item (persisted in PostgreSQL menu_images)
// @route  POST /upload-image
router.post('/upload-image', upload.single('image'), async (req, res, next) => {
  try {
    if (!req.file || !req.file.buffer) {
      return ApiResponse.error(res, {
        statusCode: 400,
        message: 'No image file uploaded',
      });
    }

    const { id, url: imageUrl } = await saveUploadedMenuImage(req.file);
    return ApiResponse.success(res, {
      statusCode: 200,
      message: 'Image uploaded successfully',
      data: { url: imageUrl, imageUrl, id },
    });
  } catch (err) {
    next(err);
  }
});

// @desc   Get all categories for dropdown pickers
// @route  GET /categories
router.get('/categories', async (req, res, next) => {
  try {
    const categories = await Category.findAll({
      order: [['displayOrder', 'ASC'], ['name', 'ASC']],
    });
    return ApiResponse.success(res, {
      statusCode: 200,
      data: categories,
    });
  } catch (err) {
    next(err);
  }
});

// @desc   Get all menu items for admin pickers
// @route  GET /items
router.get('/items', async (req, res, next) => {
  try {
    const items = await MenuItem.findAll({
      include: [{ model: Category, as: 'category', attributes: ['id', 'name', 'slug', 'icon'] }],
      order: [['updatedAt', 'DESC'], ['createdAt', 'DESC'], ['id', 'ASC']],
    });
    return ApiResponse.success(res, {
      statusCode: 200,
      data: items,
    });
  } catch (err) {
    next(err);
  }
});

// @desc   Add new menu item
// @route  POST /add-item
router.post('/add-item', upload.single('image'), async (req, res, next) => {
  try {
    const {
      name,
      price,
      description = '',
      categoryId,
      category: categoryParam,
      isVeg = false,
      available = true,
      preparationTime = 10,
    } = req.body;

    if (!name || name.trim() === '') {
      return ApiResponse.error(res, { statusCode: 400, message: 'Item Name is required' });
    }

    if (price === undefined || price === null || isNaN(parseFloat(price))) {
      return ApiResponse.error(res, { statusCode: 400, message: 'Valid Item Price is required' });
    }

    // Determine imageUrl: uploaded file takes precedence, else body imageUrl / image
    let imageUrl = req.body.imageUrl || req.body.image || '';
    if (req.file && req.file.buffer) {
      const savedImg = await saveUploadedMenuImage(req.file);
      imageUrl = savedImg.url;
    }

    // Resolve Category UUID
    let resolvedCategoryId = categoryId;
    if (!resolvedCategoryId && categoryParam) {
      // Find category by ID, slug, or name
      const cat = await Category.findOne({
        where: {
          [Category.sequelize.Sequelize.Op.or]: [
            { id: categoryParam },
            { slug: categoryParam.toLowerCase().trim() },
            { name: categoryParam.trim() },
          ],
        },
      });
      if (cat) resolvedCategoryId = cat.id;
    }

    // If still not resolved, fallback to the first active category in the database
    if (!resolvedCategoryId) {
      const defaultCat = await Category.findOne({ order: [['displayOrder', 'ASC']] });
      if (defaultCat) resolvedCategoryId = defaultCat.id;
    }

    if (!resolvedCategoryId) {
      return ApiResponse.error(res, { statusCode: 400, message: 'Valid Category is required' });
    }

    const newItem = await MenuItem.create({
      name: name.trim(),
      price: parseFloat(price),
      description: description.trim(),
      categoryId: resolvedCategoryId,
      imageUrl,
      image: imageUrl,
      isVeg: isVeg === true || isVeg === 'true' || isVeg === 1 || isVeg === '1',
      available: available === undefined ? true : available === true || available === 'true',
      preparationTime: parseInt(preparationTime) || 10,
    });

    const itemWithCat = await MenuItem.findByPk(newItem.id, {
      include: [{ model: Category, as: 'category' }],
    });

    return ApiResponse.success(res, {
      statusCode: 201,
      message: `Dish "${newItem.name}" added successfully`,
      data: itemWithCat,
    });
  } catch (err) {
    next(err);
  }
});

// @desc   Add new dynamic category into categories table
// @route  POST /add-category
router.post('/add-category', async (req, res, next) => {
  try {
    const { name, icon = '🍽️' } = req.body;

    if (!name || name.trim() === '') {
      return ApiResponse.error(res, { statusCode: 400, message: 'Category Name is required' });
    }

    const trimmedName = name.trim();
    const existing = await Category.findOne({
      where: {
        name: trimmedName,
      },
    });

    if (existing) {
      return ApiResponse.error(res, {
        statusCode: 409,
        message: `Category "${trimmedName}" already exists.`,
        data: existing,
      });
    }

    const maxOrder = (await Category.max('displayOrder')) || 0;
    const slug = trimmedName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

    const newCategory = await Category.create({
      name: trimmedName,
      icon: icon.trim() || '🍽️',
      slug,
      displayOrder: maxOrder + 1,
      isActive: true,
    });

    return ApiResponse.success(res, {
      statusCode: 201,
      message: `New Category "${newCategory.name}" seeded successfully!`,
      data: newCategory,
    });
  } catch (err) {
    next(err);
  }
});

// @desc   Update existing menu item
// @route  PUT /update-item/:id
router.put('/update-item/:id', upload.single('image'), async (req, res, next) => {
  try {
    const { id } = req.params;
    const item = await MenuItem.findByPk(id);

    if (!item) {
      return ApiResponse.error(res, {
        statusCode: 404,
        message: `Menu item #${id} not found`,
      });
    }

    const {
      name,
      price,
      description,
      categoryId,
      category: categoryParam,
      isVeg,
      available,
      preparationTime,
    } = req.body;

    const updateData = {};

    if (name !== undefined && name.trim() !== '') updateData.name = name.trim();
    if (price !== undefined && !isNaN(parseFloat(price))) updateData.price = parseFloat(price);
    if (description !== undefined) updateData.description = description.trim();
    if (isVeg !== undefined) updateData.isVeg = isVeg === true || isVeg === 'true' || isVeg === 1 || isVeg === '1';
    if (available !== undefined) updateData.available = available === true || available === 'true';
    if (preparationTime !== undefined && !isNaN(parseInt(preparationTime))) {
      updateData.preparationTime = parseInt(preparationTime);
    }

    // Image override logic
    if (req.file && req.file.buffer) {
      const savedImg = await saveUploadedMenuImage(req.file);
      updateData.imageUrl = savedImg.url;
      updateData.image = savedImg.url;
    } else if (req.body.imageUrl || req.body.image) {
      const manualUrl = req.body.imageUrl || req.body.image;
      updateData.imageUrl = manualUrl;
      updateData.image = manualUrl;
    }

    // Category resolution
    if (categoryId) {
      updateData.categoryId = categoryId;
    } else if (categoryParam) {
      const cat = await Category.findOne({
        where: {
          [Category.sequelize.Sequelize.Op.or]: [
            { id: categoryParam },
            { slug: categoryParam.toLowerCase().trim() },
            { name: categoryParam.trim() },
          ],
        },
      });
      if (cat) updateData.categoryId = cat.id;
    }

    const oldUrls = [...new Set([item.imageUrl, item.image].filter(Boolean))];

    // Execute strict update query block and always bump updatedAt so edited item moves to top
    item.set(updateData);
    item.changed('updatedAt', true);
    item.set('updatedAt', new Date());
    await item.save();

    if (updateData.imageUrl) {
      for (const oldUrl of oldUrls) {
        if (oldUrl !== updateData.imageUrl) {
          await deleteOrphanedMenuImage(oldUrl);
        }
      }
    }

    const reloaded = await MenuItem.findByPk(id, {
      include: [{ model: Category, as: 'category' }],
    });

    return ApiResponse.success(res, {
      statusCode: 200,
      message: `Dish "${reloaded.name}" updated successfully`,
      data: reloaded,
    });
  } catch (err) {
    next(err);
  }
});

// @desc   Safely purge dish from menu_items table
// @route  DELETE /remove-item/:id
router.delete('/remove-item/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    const item = await MenuItem.findByPk(id);

    if (!item) {
      return ApiResponse.error(res, {
        statusCode: 404,
        message: `Dish with ID "${id}" not found or already deleted`,
      });
    }

    const itemName = item.name;
    const oldUrls = [...new Set([item.imageUrl, item.image].filter(Boolean))];
    await item.destroy();

    for (const url of oldUrls) {
      await deleteOrphanedMenuImage(url);
    }

    return ApiResponse.success(res, {
      statusCode: 200,
      message: `Dish "${itemName}" permanently removed from menu`,
      data: { id, name: itemName },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
