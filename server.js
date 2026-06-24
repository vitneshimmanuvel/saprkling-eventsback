const express = require('express');
const dns = require('dns');
if (dns.setDefaultResultOrder) {
  dns.setDefaultResultOrder('ipv4first');
}
const cors = require('cors');
const multer = require('multer');
const cloudinary = require('cloudinary').v2;
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const { pool, initDB } = require('./db');

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());

// Cloudinary config
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// Multer config for file uploads (store in memory temporarily)
const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024 }, // 100MB max
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('video/')) {
      cb(null, true);
    } else {
      cb(new Error('Only video files are allowed'), false);
    }
  },
});

// Multer config for image uploads
const uploadImage = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB max
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed'), false);
    }
  },
});

// JWT Auth Middleware
function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized - No token provided' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.admin = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Unauthorized - Invalid token' });
  }
}

// ========================
// PUBLIC ROUTES
// ========================

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Sparkling Events API is running' });
});

// Submit contact form (public)
app.post('/api/leads', async (req, res) => {
  try {
    const { name, email, phone, message } = req.body;

    if (!name || !phone) {
      return res.status(400).json({ error: 'Name and phone are required' });
    }

    const result = await pool.query(
      'INSERT INTO leads (name, email, phone, message) VALUES ($1, $2, $3, $4) RETURNING *',
      [name, email || null, phone, message || null]
    );

    res.status(201).json({ success: true, lead: result.rows[0] });
  } catch (err) {
    console.error('Error creating lead:', err.message);
    res.status(500).json({ error: 'Failed to submit contact form' });
  }
});

// Get videos (public - for displaying on main website)
app.get('/api/videos', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, title, video_url, thumbnail_url, created_at FROM videos ORDER BY created_at DESC'
    );
    res.json({ videos: result.rows });
  } catch (err) {
    console.error('Error fetching videos:', err.message);
    res.status(500).json({ error: 'Failed to fetch videos' });
  }
});

// Get settings (public)
app.get('/api/settings', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM settings');
    const settings = {};
    result.rows.forEach(row => {
      settings[row.key] = row.value;
    });
    res.json({ settings });
  } catch (err) {
    console.error('Error fetching settings:', err.message);
    res.status(500).json({ error: 'Failed to fetch settings' });
  }
});

// Get services (public - returns visible services only)
app.get('/api/services', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, name, price, description, video_url, created_at FROM services WHERE is_visible = TRUE ORDER BY id ASC'
    );
    res.json({ services: result.rows });
  } catch (err) {
    console.error('Error fetching services:', err.message);
    res.status(500).json({ error: 'Failed to fetch services' });
  }
});

// Get slider images (public - returns active images only)
app.get('/api/slider-images', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, title, image_url, display_order, created_at FROM slider_images WHERE is_active = TRUE ORDER BY display_order ASC'
    );
    res.json({ images: result.rows });
  } catch (err) {
    console.error('Error fetching slider images:', err.message);
    res.status(500).json({ error: 'Failed to fetch slider images' });
  }
});

// Get testimonials (public - returns visible only)
app.get('/api/testimonials', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, client_name, designation, message, rating, image_url, created_at FROM testimonials WHERE is_visible = TRUE ORDER BY created_at DESC'
    );
    res.json({ testimonials: result.rows });
  } catch (err) {
    console.error('Error fetching testimonials:', err.message);
    res.status(500).json({ error: 'Failed to fetch testimonials' });
  }
});

// ========================
// ADMIN ROUTES
// ========================

// Admin Login
app.post('/api/admin/login', async (req, res) => {
  try {
    const { username, password } = req.body;

    if (
      username === process.env.ADMIN_USERNAME &&
      password === process.env.ADMIN_PASSWORD
    ) {
      const token = jwt.sign(
        { username, role: 'admin' },
        process.env.JWT_SECRET,
        { expiresIn: '24h' }
      );
      return res.json({ success: true, token });
    }

    return res.status(401).json({ error: 'Invalid credentials' });
  } catch (err) {
    console.error('Login error:', err.message);
    res.status(500).json({ error: 'Login failed' });
  }
});

// Get all leads (protected)
app.get('/api/admin/leads', authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM leads ORDER BY created_at DESC'
    );
    res.json({ leads: result.rows });
  } catch (err) {
    console.error('Error fetching leads:', err.message);
    res.status(500).json({ error: 'Failed to fetch leads' });
  }
});

// Delete a lead (protected)
app.delete('/api/admin/leads/:id', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query('DELETE FROM leads WHERE id = $1', [id]);
    res.json({ success: true, message: 'Lead deleted' });
  } catch (err) {
    console.error('Error deleting lead:', err.message);
    res.status(500).json({ error: 'Failed to delete lead' });
  }
});

// Upload video (protected) - uploads to Cloudinary, saves URL to Neon DB
app.post('/api/admin/videos', authMiddleware, upload.single('video'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No video file uploaded' });
    }

    const { title } = req.body;
    if (!title) {
      return res.status(400).json({ error: 'Video title is required' });
    }

    // Upload to Cloudinary using stream
    const uploadResult = await new Promise((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          resource_type: 'video',
          folder: 'sparkling_events',
          transformation: [
            { quality: 'auto', fetch_format: 'auto' },
          ],
        },
        (error, result) => {
          if (error) reject(error);
          else resolve(result);
        }
      );

      uploadStream.end(req.file.buffer);
    });

    // Generate thumbnail URL from Cloudinary
    const thumbnailUrl = cloudinary.url(uploadResult.public_id, {
      resource_type: 'video',
      format: 'jpg',
      transformation: [
        { width: 640, height: 360, crop: 'fill' },
        { quality: 'auto' },
      ],
    });

    // Save only the URL to Neon DB (not the video data itself)
    const result = await pool.query(
      'INSERT INTO videos (title, video_url, public_id, thumbnail_url) VALUES ($1, $2, $3, $4) RETURNING *',
      [title, uploadResult.secure_url, uploadResult.public_id, thumbnailUrl]
    );

    res.status(201).json({ success: true, video: result.rows[0] });
  } catch (err) {
    console.error('Error uploading video:', err.message);
    res.status(500).json({ error: 'Failed to upload video' });
  }
});

// Delete video (protected) - removes from both Cloudinary and DB
app.delete('/api/admin/videos/:id', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;

    // Get the video record first to find Cloudinary public_id
    const videoResult = await pool.query('SELECT * FROM videos WHERE id = $1', [id]);
    if (videoResult.rows.length === 0) {
      return res.status(404).json({ error: 'Video not found' });
    }

    const video = videoResult.rows[0];

    // Delete from Cloudinary
    try {
      await cloudinary.uploader.destroy(video.public_id, { resource_type: 'video' });
    } catch (cloudErr) {
      console.error('Cloudinary delete warning:', cloudErr.message);
      // Continue even if Cloudinary delete fails
    }

    // Delete from DB
    await pool.query('DELETE FROM videos WHERE id = $1', [id]);

    res.json({ success: true, message: 'Video deleted' });
  } catch (err) {
    console.error('Error deleting video:', err.message);
    res.status(500).json({ error: 'Failed to delete video' });
  }
});

// Get all services (protected)
app.get('/api/admin/services', authMiddleware, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM services ORDER BY id ASC');
    res.json({ services: result.rows });
  } catch (err) {
    console.error('Error fetching services for admin:', err.message);
    res.status(500).json({ error: 'Failed to fetch services' });
  }
});

// Update settings (protected)
app.post('/api/admin/settings', authMiddleware, async (req, res) => {
  try {
    const { key, value } = req.body;
    if (!key || value === undefined) {
      return res.status(400).json({ error: 'Key and value are required' });
    }

    await pool.query(
      'INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
      [key, String(value)]
    );

    res.json({ success: true, message: `Setting ${key} updated` });
  } catch (err) {
    console.error('Error updating settings:', err.message);
    res.status(500).json({ error: 'Failed to update setting' });
  }
});

// Add a service (protected) - supports optional video file
app.post('/api/admin/services', authMiddleware, upload.single('video'), async (req, res) => {
  try {
    const { name, price, description, is_visible } = req.body;
    if (!name || !price) {
      return res.status(400).json({ error: 'Name and price are required' });
    }

    let videoUrl = null;
    let publicId = null;

    if (req.file) {
      const uploadResult = await new Promise((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
          {
            resource_type: 'video',
            folder: 'sparkling_events_services',
            transformation: [
              { quality: 'auto', fetch_format: 'auto' },
            ],
          },
          (error, result) => {
            if (error) reject(error);
            else resolve(result);
          }
        );
        uploadStream.end(req.file.buffer);
      });
      videoUrl = uploadResult.secure_url;
      publicId = uploadResult.public_id;
    }

    const isVisibleBool = is_visible === 'false' ? false : true;

    const result = await pool.query(
      'INSERT INTO services (name, price, description, video_url, public_id, is_visible) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
      [name, price, description || '', videoUrl, publicId, isVisibleBool]
    );

    res.status(201).json({ success: true, service: result.rows[0] });
  } catch (err) {
    console.error('Error creating service:', err.message);
    res.status(500).json({ error: 'Failed to create service' });
  }
});

// Edit a service (protected) - supports optional video file or removal of video
app.put('/api/admin/services/:id', authMiddleware, upload.single('video'), async (req, res) => {
  try {
    const { id } = req.params;
    const { name, price, description, is_visible, remove_video } = req.body;

    if (!name || !price) {
      return res.status(400).json({ error: 'Name and price are required' });
    }

    // Get the existing service first
    const serviceCheck = await pool.query('SELECT * FROM services WHERE id = $1', [id]);
    if (serviceCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Service not found' });
    }
    const currentService = serviceCheck.rows[0];

    let videoUrl = currentService.video_url;
    let publicId = currentService.public_id;

    // Handle video removal
    if (remove_video === 'true') {
      if (publicId) {
        try {
          await cloudinary.uploader.destroy(publicId, { resource_type: 'video' });
        } catch (cErr) {
          console.warn('Cloudinary delete warning during update:', cErr.message);
        }
      }
      videoUrl = null;
      publicId = null;
    }

    // Handle new video upload
    if (req.file) {
      // Delete old video if it exists
      if (publicId) {
        try {
          await cloudinary.uploader.destroy(publicId, { resource_type: 'video' });
        } catch (cErr) {
          console.warn('Cloudinary delete warning during update:', cErr.message);
        }
      }

      const uploadResult = await new Promise((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
          {
            resource_type: 'video',
            folder: 'sparkling_events_services',
            transformation: [
              { quality: 'auto', fetch_format: 'auto' },
            ],
          },
          (error, result) => {
            if (error) reject(error);
            else resolve(result);
          }
        );
        uploadStream.end(req.file.buffer);
      });
      videoUrl = uploadResult.secure_url;
      publicId = uploadResult.public_id;
    }

    const isVisibleBool = is_visible === 'false' ? false : true;

    const result = await pool.query(
      'UPDATE services SET name = $1, price = $2, description = $3, video_url = $4, public_id = $5, is_visible = $6 WHERE id = $7 RETURNING *',
      [name, price, description || '', videoUrl, publicId, isVisibleBool, id]
    );

    res.json({ success: true, service: result.rows[0] });
  } catch (err) {
    console.error('Error updating service:', err.message);
    res.status(500).json({ error: 'Failed to update service' });
  }
});

// Delete a service (protected)
app.delete('/api/admin/services/:id', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;

    // Get service to find public_id
    const serviceCheck = await pool.query('SELECT * FROM services WHERE id = $1', [id]);
    if (serviceCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Service not found' });
    }
    const service = serviceCheck.rows[0];

    // Delete from Cloudinary if video exists
    if (service.public_id) {
      try {
        await cloudinary.uploader.destroy(service.public_id, { resource_type: 'video' });
      } catch (cErr) {
        console.warn('Cloudinary delete warning during service delete:', cErr.message);
      }
    }

    await pool.query('DELETE FROM services WHERE id = $1', [id]);
    res.json({ success: true, message: 'Service deleted successfully' });
  } catch (err) {
    console.error('Error deleting service:', err.message);
    res.status(500).json({ error: 'Failed to delete service' });
  }
});

// ========================
// SLIDER IMAGES ADMIN ROUTES
// ========================

// Get all slider images (admin - includes inactive)
app.get('/api/admin/slider-images', authMiddleware, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM slider_images ORDER BY display_order ASC');
    res.json({ images: result.rows });
  } catch (err) {
    console.error('Error fetching slider images for admin:', err.message);
    res.status(500).json({ error: 'Failed to fetch slider images' });
  }
});

// Upload new slider image (admin)
app.post('/api/admin/slider-images', authMiddleware, uploadImage.single('image'), async (req, res) => {
  try {
    const { title, display_order, is_active } = req.body;
    let imageUrl = '';
    let publicId = '';

    if (req.file) {
      const uploadResult = await new Promise((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
          {
            resource_type: 'image',
            folder: 'sparkling_events_slider',
            transformation: [{ quality: 'auto', fetch_format: 'auto' }],
          },
          (error, result) => {
            if (error) reject(error);
            else resolve(result);
          }
        );
        uploadStream.end(req.file.buffer);
      });
      imageUrl = uploadResult.secure_url;
      publicId = uploadResult.public_id;
    } else {
      return res.status(400).json({ error: 'Image file is required' });
    }

    const isActiveBool = is_active === 'false' ? false : true;
    const order = parseInt(display_order) || 0;

    const result = await pool.query(
      'INSERT INTO slider_images (title, image_url, public_id, display_order, is_active) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [title || '', imageUrl, publicId, order, isActiveBool]
    );

    res.status(201).json({ success: true, image: result.rows[0] });
  } catch (err) {
    console.error('Error uploading slider image:', err.message);
    res.status(500).json({ error: 'Failed to upload slider image' });
  }
});

// Update slider image (admin)
app.put('/api/admin/slider-images/:id', authMiddleware, uploadImage.single('image'), async (req, res) => {
  try {
    const { id } = req.params;
    const { title, display_order, is_active } = req.body;

    const existing = await pool.query('SELECT * FROM slider_images WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Slider image not found' });
    }

    let imageUrl = existing.rows[0].image_url;
    let publicId = existing.rows[0].public_id;

    if (req.file) {
      // Delete old image from Cloudinary if it has a public_id
      if (publicId) {
        try {
          await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
        } catch (cErr) {
          console.warn('Cloudinary delete warning:', cErr.message);
        }
      }

      const uploadResult = await new Promise((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
          {
            resource_type: 'image',
            folder: 'sparkling_events_slider',
            transformation: [{ quality: 'auto', fetch_format: 'auto' }],
          },
          (error, result) => {
            if (error) reject(error);
            else resolve(result);
          }
        );
        uploadStream.end(req.file.buffer);
      });
      imageUrl = uploadResult.secure_url;
      publicId = uploadResult.public_id;
    }

    const isActiveBool = is_active === 'false' ? false : true;
    const order = parseInt(display_order) || existing.rows[0].display_order;

    const result = await pool.query(
      'UPDATE slider_images SET title = $1, image_url = $2, public_id = $3, display_order = $4, is_active = $5 WHERE id = $6 RETURNING *',
      [title !== undefined ? title : existing.rows[0].title, imageUrl, publicId, order, isActiveBool, id]
    );

    res.json({ success: true, image: result.rows[0] });
  } catch (err) {
    console.error('Error updating slider image:', err.message);
    res.status(500).json({ error: 'Failed to update slider image' });
  }
});

// Delete slider image (admin)
app.delete('/api/admin/slider-images/:id', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;

    const existing = await pool.query('SELECT * FROM slider_images WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Slider image not found' });
    }

    if (existing.rows[0].public_id) {
      try {
        await cloudinary.uploader.destroy(existing.rows[0].public_id, { resource_type: 'image' });
      } catch (cErr) {
        console.warn('Cloudinary delete warning:', cErr.message);
      }
    }

    await pool.query('DELETE FROM slider_images WHERE id = $1', [id]);
    res.json({ success: true, message: 'Slider image deleted' });
  } catch (err) {
    console.error('Error deleting slider image:', err.message);
    res.status(500).json({ error: 'Failed to delete slider image' });
  }
});

// ========================
// TESTIMONIALS ADMIN ROUTES
// ========================

// Get all testimonials (admin - includes hidden)
app.get('/api/admin/testimonials', authMiddleware, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM testimonials ORDER BY created_at DESC');
    res.json({ testimonials: result.rows });
  } catch (err) {
    console.error('Error fetching testimonials for admin:', err.message);
    res.status(500).json({ error: 'Failed to fetch testimonials' });
  }
});

// Create testimonial (admin)
app.post('/api/admin/testimonials', authMiddleware, uploadImage.single('image'), async (req, res) => {
  try {
    const { client_name, designation, message, rating, is_visible } = req.body;

    if (!client_name || !message) {
      return res.status(400).json({ error: 'Client name and message are required' });
    }

    let imageUrl = null;
    let publicId = null;

    if (req.file) {
      const uploadResult = await new Promise((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
          {
            resource_type: 'image',
            folder: 'sparkling_events_testimonials',
            transformation: [{ width: 200, height: 200, crop: 'fill', gravity: 'face' }, { quality: 'auto' }],
          },
          (error, result) => {
            if (error) reject(error);
            else resolve(result);
          }
        );
        uploadStream.end(req.file.buffer);
      });
      imageUrl = uploadResult.secure_url;
      publicId = uploadResult.public_id;
    }

    const isVisibleBool = is_visible === 'false' ? false : true;
    const ratingNum = parseInt(rating) || 5;

    const result = await pool.query(
      'INSERT INTO testimonials (client_name, designation, message, rating, image_url, public_id, is_visible) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *',
      [client_name, designation || '', message, ratingNum, imageUrl, publicId, isVisibleBool]
    );

    res.status(201).json({ success: true, testimonial: result.rows[0] });
  } catch (err) {
    console.error('Error creating testimonial:', err.message);
    res.status(500).json({ error: 'Failed to create testimonial' });
  }
});

// Update testimonial (admin)
app.put('/api/admin/testimonials/:id', authMiddleware, uploadImage.single('image'), async (req, res) => {
  try {
    const { id } = req.params;
    const { client_name, designation, message, rating, is_visible, remove_image } = req.body;

    if (!client_name || !message) {
      return res.status(400).json({ error: 'Client name and message are required' });
    }

    const existing = await pool.query('SELECT * FROM testimonials WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Testimonial not found' });
    }

    let imageUrl = existing.rows[0].image_url;
    let publicId = existing.rows[0].public_id;

    // Handle image removal
    if (remove_image === 'true') {
      if (publicId) {
        try {
          await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
        } catch (cErr) {
          console.warn('Cloudinary delete warning:', cErr.message);
        }
      }
      imageUrl = null;
      publicId = null;
    }

    // Handle new image upload
    if (req.file) {
      if (publicId) {
        try {
          await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
        } catch (cErr) {
          console.warn('Cloudinary delete warning:', cErr.message);
        }
      }

      const uploadResult = await new Promise((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
          {
            resource_type: 'image',
            folder: 'sparkling_events_testimonials',
            transformation: [{ width: 200, height: 200, crop: 'fill', gravity: 'face' }, { quality: 'auto' }],
          },
          (error, result) => {
            if (error) reject(error);
            else resolve(result);
          }
        );
        uploadStream.end(req.file.buffer);
      });
      imageUrl = uploadResult.secure_url;
      publicId = uploadResult.public_id;
    }

    const isVisibleBool = is_visible === 'false' ? false : true;
    const ratingNum = parseInt(rating) || 5;

    const result = await pool.query(
      'UPDATE testimonials SET client_name = $1, designation = $2, message = $3, rating = $4, image_url = $5, public_id = $6, is_visible = $7 WHERE id = $8 RETURNING *',
      [client_name, designation || '', message, ratingNum, imageUrl, publicId, isVisibleBool, id]
    );

    res.json({ success: true, testimonial: result.rows[0] });
  } catch (err) {
    console.error('Error updating testimonial:', err.message);
    res.status(500).json({ error: 'Failed to update testimonial' });
  }
});

// Delete testimonial (admin)
app.delete('/api/admin/testimonials/:id', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;

    const existing = await pool.query('SELECT * FROM testimonials WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Testimonial not found' });
    }

    if (existing.rows[0].public_id) {
      try {
        await cloudinary.uploader.destroy(existing.rows[0].public_id, { resource_type: 'image' });
      } catch (cErr) {
        console.warn('Cloudinary delete warning:', cErr.message);
      }
    }

    await pool.query('DELETE FROM testimonials WHERE id = $1', [id]);
    res.json({ success: true, message: 'Testimonial deleted' });
  } catch (err) {
    console.error('Error deleting testimonial:', err.message);
    res.status(500).json({ error: 'Failed to delete testimonial' });
  }
});

// ========================
// GRID IMAGES API ROUTES (3D Columns Grid)
// ========================

// Get grid images (public)
app.get('/api/grid-images', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM grid_images ORDER BY col_index ASC, display_order ASC');
    res.json({ images: result.rows });
  } catch (err) {
    console.error('Error fetching grid images:', err.message);
    res.status(500).json({ error: 'Failed to fetch grid images' });
  }
});

// Get all grid images (admin)
app.get('/api/admin/grid-images', authMiddleware, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM grid_images ORDER BY col_index ASC, display_order ASC');
    res.json({ images: result.rows });
  } catch (err) {
    console.error('Error fetching grid images for admin:', err.message);
    res.status(500).json({ error: 'Failed to fetch grid images' });
  }
});

// Upload new grid image (admin)
app.post('/api/admin/grid-images', authMiddleware, uploadImage.single('image'), async (req, res) => {
  try {
    const { col_index, display_order } = req.body;
    let imageUrl = '';
    let publicId = '';

    if (req.file) {
      const uploadResult = await new Promise((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
          {
            resource_type: 'image',
            folder: 'sparkling_events_grid',
            transformation: [{ quality: 'auto', fetch_format: 'auto' }],
          },
          (error, result) => {
            if (error) reject(error);
            else resolve(result);
          }
        );
        uploadStream.end(req.file.buffer);
      });
      imageUrl = uploadResult.secure_url;
      publicId = uploadResult.public_id;
    } else {
      return res.status(400).json({ error: 'Image file is required' });
    }

    const colIndexVal = parseInt(col_index) || 1;
    const orderVal = parseInt(display_order) || 0;

    const result = await pool.query(
      'INSERT INTO grid_images (image_url, public_id, col_index, display_order) VALUES ($1, $2, $3, $4) RETURNING *',
      [imageUrl, publicId, colIndexVal, orderVal]
    );

    res.status(201).json({ success: true, image: result.rows[0] });
  } catch (err) {
    console.error('Error uploading grid image:', err.message);
    res.status(500).json({ error: 'Failed to upload grid image' });
  }
});

// Update grid image (admin)
app.put('/api/admin/grid-images/:id', authMiddleware, uploadImage.single('image'), async (req, res) => {
  try {
    const { id } = req.params;
    const { col_index, display_order } = req.body;

    const existing = await pool.query('SELECT * FROM grid_images WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Grid image not found' });
    }

    let imageUrl = existing.rows[0].image_url;
    let publicId = existing.rows[0].public_id;

    if (req.file) {
      if (publicId) {
        try {
          await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
        } catch (cErr) {
          console.warn('Cloudinary delete warning:', cErr.message);
        }
      }

      const uploadResult = await new Promise((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
          {
            resource_type: 'image',
            folder: 'sparkling_events_grid',
            transformation: [{ quality: 'auto', fetch_format: 'auto' }],
          },
          (error, result) => {
            if (error) reject(error);
            else resolve(result);
          }
        );
        uploadStream.end(req.file.buffer);
      });
      imageUrl = uploadResult.secure_url;
      publicId = uploadResult.public_id;
    }

    const colIndexVal = col_index !== undefined ? parseInt(col_index) : existing.rows[0].col_index;
    const orderVal = display_order !== undefined ? parseInt(display_order) : existing.rows[0].display_order;

    const result = await pool.query(
      'UPDATE grid_images SET image_url = $1, public_id = $2, col_index = $3, display_order = $4 WHERE id = $5 RETURNING *',
      [imageUrl, publicId, colIndexVal, orderVal, id]
    );

    res.json({ success: true, image: result.rows[0] });
  } catch (err) {
    console.error('Error updating grid image:', err.message);
    res.status(500).json({ error: 'Failed to update grid image' });
  }
});

// Delete grid image (admin)
app.delete('/api/admin/grid-images/:id', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;

    const existing = await pool.query('SELECT * FROM grid_images WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Grid image not found' });
    }

    if (existing.rows[0].public_id) {
      try {
        await cloudinary.uploader.destroy(existing.rows[0].public_id, { resource_type: 'image' });
      } catch (cErr) {
        console.warn('Cloudinary delete warning:', cErr.message);
      }
    }

    await pool.query('DELETE FROM grid_images WHERE id = $1', [id]);
    res.json({ success: true, message: 'Grid image deleted' });
  } catch (err) {
    console.error('Error deleting grid image:', err.message);
    res.status(500).json({ error: 'Failed to delete grid image' });
  }
});

// ========================
// ELITE INSTITUTIONS API ROUTES
// ========================

// Get institutions (public)
app.get('/api/institutions', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM institutions ORDER BY display_order ASC, id ASC');
    res.json({ institutions: result.rows });
  } catch (err) {
    console.error('Error fetching institutions:', err.message);
    res.status(500).json({ error: 'Failed to fetch institutions' });
  }
});

// Get all institutions (admin)
app.get('/api/admin/institutions', authMiddleware, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM institutions ORDER BY display_order ASC, id ASC');
    res.json({ institutions: result.rows });
  } catch (err) {
    console.error('Error fetching institutions for admin:', err.message);
    res.status(500).json({ error: 'Failed to fetch institutions' });
  }
});

// Create new institution (admin)
app.post('/api/admin/institutions', authMiddleware, async (req, res) => {
  try {
    const { name, display_order } = req.body;
    if (!name) {
      return res.status(400).json({ error: 'Name is required' });
    }
    const orderVal = parseInt(display_order) || 0;
    const result = await pool.query(
      'INSERT INTO institutions (name, display_order) VALUES ($1, $2) RETURNING *',
      [name, orderVal]
    );
    res.status(201).json({ success: true, institution: result.rows[0] });
  } catch (err) {
    console.error('Error creating institution:', err.message);
    res.status(500).json({ error: 'Failed to create institution' });
  }
});

// Update institution (admin)
app.put('/api/admin/institutions/:id', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, display_order } = req.body;
    
    const existing = await pool.query('SELECT * FROM institutions WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Institution not found' });
    }

    const nameVal = name !== undefined ? name : existing.rows[0].name;
    const orderVal = display_order !== undefined ? parseInt(display_order) : existing.rows[0].display_order;

    const result = await pool.query(
      'UPDATE institutions SET name = $1, display_order = $2 WHERE id = $3 RETURNING *',
      [nameVal, orderVal, id]
    );
    res.json({ success: true, institution: result.rows[0] });
  } catch (err) {
    console.error('Error updating institution:', err.message);
    res.status(500).json({ error: 'Failed to update institution' });
  }
});

// Delete institution (admin)
app.delete('/api/admin/institutions/:id', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    
    const existing = await pool.query('SELECT * FROM institutions WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Institution not found' });
    }

    await pool.query('DELETE FROM institutions WHERE id = $1', [id]);
    res.json({ success: true, message: 'Institution deleted' });
  } catch (err) {
    console.error('Error deleting institution:', err.message);
    res.status(500).json({ error: 'Failed to delete institution' });
  }
});

// ========================
// START SERVER
// ========================
async function start() {
  await initDB();
  
  // Only start standard Express listener if NOT running on Vercel
  if (process.env.NODE_ENV !== 'production' || !process.env.VERCEL) {
    app.listen(PORT, () => {
      console.log(`🚀 Sparkling Events API running on http://localhost:${PORT}`);
    });
  }
}

start();

module.exports = app;
