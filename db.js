const { Pool } = require('pg');
const dns = require('dns');

// Global DNS lookup override to robustly handle getaddrinfo ENOTFOUND errors on Windows
const originalLookup = dns.lookup;
const fallbackResolver = new dns.Resolver();
fallbackResolver.setServers(['1.1.1.1', '8.8.8.8']);

dns.lookup = function(hostname, options, callback) {
  const cb = typeof options === 'function' ? options : callback;
  const opts = typeof options === 'object' ? options : {};

  originalLookup(hostname, opts, (err, address, family) => {
    if (!err) {
      return cb(null, address, family);
    }
    
    // Fall back to direct DNS queries if the OS resolver encounters ENOTFOUND / EAI_AGAIN
    if (err.code === 'ENOTFOUND' || err.code === 'EAI_AGAIN') {
      console.warn(`[DNS Override] System lookup failed for ${hostname}: ${err.message}. Trying standard resolve4...`);
      dns.resolve4(hostname, (resErr, addresses) => {
        if (!resErr && addresses && addresses.length > 0) {
          if (opts.all) {
            return cb(null, addresses.map(ip => ({ address: ip, family: 4 })));
          }
          return cb(null, addresses[0], 4);
        }
        
        console.warn(`[DNS Override] Resolve4 failed: ${resErr ? resErr.message : 'no addresses'}. Querying Cloudflare/Google DNS resolvers (1.1.1.1)...`);
        fallbackResolver.resolve4(hostname, (fallbackErr, fallbackAddresses) => {
          if (!fallbackErr && fallbackAddresses && fallbackAddresses.length > 0) {
            if (opts.all) {
              return cb(null, fallbackAddresses.map(ip => ({ address: ip, family: 4 })));
            }
            return cb(null, fallbackAddresses[0], 4);
          }
          cb(err); // Return original OS lookup error if fallback also fails
        });
      });
    } else {
      cb(err);
    }
  });
};

if (dns.setDefaultResultOrder) {
  dns.setDefaultResultOrder('ipv4first');
}
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false,
  },
});

// Initialize database tables
async function initDB() {
  let client;
  try {
    client = await pool.connect();
    
    // Create leads table
    await client.query(`
      CREATE TABLE IF NOT EXISTS leads (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT,
        phone TEXT NOT NULL,
        message TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      );
    `);

    // Create videos table - stores Cloudinary URL only, not actual video data
    await client.query(`
      CREATE TABLE IF NOT EXISTS videos (
        id SERIAL PRIMARY KEY,
        title TEXT NOT NULL,
        video_url TEXT NOT NULL,
        public_id TEXT NOT NULL,
        thumbnail_url TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      );
    `);

    // Create settings table
    await client.query(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);

    // Create services table
    await client.query(`
      CREATE TABLE IF NOT EXISTS services (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        price TEXT NOT NULL,
        description TEXT,
        video_url TEXT,
        public_id TEXT,
        is_visible BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT NOW()
      );
    `);

    // Create slider_images table
    await client.query(`
      CREATE TABLE IF NOT EXISTS slider_images (
        id SERIAL PRIMARY KEY,
        title TEXT,
        image_url TEXT NOT NULL,
        public_id TEXT,
        display_order INT DEFAULT 0,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT NOW()
      );
    `);

    // Create testimonials table
    await client.query(`
      CREATE TABLE IF NOT EXISTS testimonials (
        id SERIAL PRIMARY KEY,
        client_name TEXT NOT NULL,
        designation TEXT,
        message TEXT NOT NULL,
        rating INT DEFAULT 5,
        image_url TEXT,
        public_id TEXT,
        is_visible BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT NOW()
      );
    `);

    // Create grid_images table (for 3D columns animated grid)
    await client.query(`
      CREATE TABLE IF NOT EXISTS grid_images (
        id SERIAL PRIMARY KEY,
        image_url TEXT NOT NULL,
        public_id TEXT,
        col_index INT DEFAULT 1, -- 1, 2, or 3
        display_order INT DEFAULT 0,
        created_at TIMESTAMP DEFAULT NOW()
      );
    `);

    // Create institutions table (for specialized page elite list)
    await client.query(`
      CREATE TABLE IF NOT EXISTS institutions (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        display_order INT DEFAULT 0,
        created_at TIMESTAMP DEFAULT NOW()
      );
    `);

    // Seed default settings
    const settingsCheck = await client.query("SELECT * FROM settings WHERE key = 'services_section_visible'");
    if (settingsCheck.rows.length === 0) {
      await client.query("INSERT INTO settings (key, value) VALUES ('services_section_visible', 'true')");
    }

    // Seed initial slider images if empty
    const sliderCheck = await client.query("SELECT COUNT(*) FROM slider_images");
    if (parseInt(sliderCheck.rows[0].count) === 0) {
      const initialImages = [
        { title: 'Event Photo 1', image_url: '/1.jpg', order: 1 },
        { title: 'Event Photo 2', image_url: '/2.jpg', order: 2 },
        { title: 'Event Photo 3', image_url: '/3.jpg', order: 3 },
        { title: 'Event Photo 4', image_url: '/4.jpg', order: 4 },
        { title: 'Event Photo 5', image_url: '/5.jpg', order: 5 },
        { title: 'Event Photo 6', image_url: '/6.jpg', order: 6 },
        { title: 'Event Photo 7', image_url: '/7.jpg', order: 7 },
        { title: 'Event Photo 8', image_url: '/8.jpg', order: 8 },
      ];
      for (const img of initialImages) {
        await client.query(
          "INSERT INTO slider_images (title, image_url, public_id, display_order, is_active) VALUES ($1, $2, $3, $4, TRUE)",
          [img.title, img.image_url, '', img.order]
        );
      }
      console.log('✅ Initial slider images seeded');
    }

    // Seed initial testimonials if empty
    const testimonialCheck = await client.query("SELECT COUNT(*) FROM testimonials");
    if (parseInt(testimonialCheck.rows[0].count) === 0) {
      const initialTestimonials = [
        { client_name: 'Rajesh Kumar', designation: 'Corporate Client', message: 'Sparkling Events made our corporate event truly memorable. The team was professional and creative beyond our expectations!', rating: 5 },
        { client_name: 'Priya Sharma', designation: 'Wedding Client', message: 'Our wedding was a dream come true thanks to Sparkling Events. Every detail was perfectly executed with such elegance.', rating: 5 },
        { client_name: 'Arun Vijay', designation: 'College Fest Organizer', message: 'The college fest organized by Sparkling Events was the best we have ever had. Students loved every moment of it!', rating: 5 },
      ];
      for (const t of initialTestimonials) {
        await client.query(
          "INSERT INTO testimonials (client_name, designation, message, rating, is_visible) VALUES ($1, $2, $3, $4, TRUE)",
          [t.client_name, t.designation, t.message, t.rating]
        );
      }
      console.log('✅ Initial testimonials seeded');
    }

    // Seed initial services if empty
    const servicesCheck = await client.query("SELECT COUNT(*) FROM services");
    if (parseInt(servicesCheck.rows[0].count) === 0) {
      const initialServices = [
        { name: "Wedding Budget Decor", price: "9,999", description: "Celebrate in style with our unique and creative touch designed exclusively for your special moments." },
        { name: "Birthday Surprise", price: "4,999", description: "Celebrate in style with our unique and creative touch designed exclusively for your special moments." },
        { name: "Unplug Live Band", price: "29,999", description: "Celebrate in style with our unique and creative touch designed exclusively for your special moments." },
        { name: "Theme Entry", price: "9,999", description: "Celebrate in style with our unique and creative touch designed exclusively for your special moments." },
        { name: "Welcome Dance DJ", price: "29,999", description: "Celebrate in style with our unique and creative touch designed exclusively for your special moments." },
        { name: "Chendamelam", price: "9,999", description: "Celebrate in style with our unique and creative touch designed exclusively for your special moments." }
      ];

      for (const service of initialServices) {
        await client.query(
          "INSERT INTO services (name, price, description, is_visible) VALUES ($1, $2, $3, TRUE)",
          [service.name, service.price, service.description]
        );
      }
      console.log('✅ Initial services seeded');
    }

    // Seed initial grid images if empty
    const gridCheck = await client.query("SELECT COUNT(*) FROM grid_images");
    if (parseInt(gridCheck.rows[0].count) === 0) {
      const initialGridImages = [
        // Column 1
        { image_url: '/1.jpg', col_index: 1, order: 1 },
        { image_url: '/2.jpg', col_index: 1, order: 2 },
        { image_url: '/3.jpg', col_index: 1, order: 3 },
        // Column 2
        { image_url: '/4.jpg', col_index: 2, order: 1 },
        { image_url: '/5.jpg', col_index: 2, order: 2 },
        { image_url: '/6.jpg', col_index: 2, order: 3 },
        // Column 3
        { image_url: '/7.jpg', col_index: 3, order: 1 },
        { image_url: '/8.jpg', col_index: 3, order: 2 },
        { image_url: '/1.jpg', col_index: 3, order: 3 }
      ];
      for (const img of initialGridImages) {
        await client.query(
          "INSERT INTO grid_images (image_url, public_id, col_index, display_order) VALUES ($1, $2, $3, $4)",
          [img.image_url, '', img.col_index, img.order]
        );
      }
      console.log('✅ Initial grid images seeded');
    }

    // Seed initial institutions if empty
    const instCheck = await client.query("SELECT COUNT(*) FROM institutions");
    if (parseInt(instCheck.rows[0].count) === 0) {
      const defaultInsts = [
        "VETINSTITUTION YUGA FEST",
        "KSR INSTITUTION",
        "NANDHA INSTITUTION",
        "SRI SHANMUGA INSTITUTION",
        "BUILDERS ENGINEERING COLLEGE",
        "PAVENTHAR INSTITUTION",
        "SRI VASAVI INSTITUTION"
      ];
      for (let i = 0; i < defaultInsts.length; i++) {
        await client.query(
          "INSERT INTO institutions (name, display_order) VALUES ($1, $2)",
          [defaultInsts[i], i + 1]
        );
      }
      console.log('✅ Initial institutions seeded');
    }

    console.log('✅ Database tables initialized successfully');
  } catch (err) {
    console.error('❌ Error initializing database:', err.message);
  } finally {
    if (client) {
      client.release();
    }
  }
}

module.exports = { pool, initDB };
