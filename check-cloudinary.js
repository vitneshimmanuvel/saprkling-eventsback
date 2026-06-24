const cloudinary = require('cloudinary').v2;
require('dotenv').config();

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

console.log('Testing Cloudinary config...');
console.log('Cloud Name:', process.env.CLOUDINARY_CLOUD_NAME);
console.log('API Key:', process.env.CLOUDINARY_API_KEY);

// Ping Cloudinary API by requesting account usage details
cloudinary.api.usage()
  .then(result => {
    console.log('✅ Cloudinary connection successful!');
    console.log('Usage Plan:', result.plan);
    process.exit(0);
  })
  .catch(err => {
    console.error('❌ Cloudinary connection failed:', err);
    process.exit(1);
  });
