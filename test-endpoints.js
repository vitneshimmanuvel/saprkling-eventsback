const http = require('http');

// Helper to make a GET request
function get(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let data = '';
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(data) }));
    }).on('error', reject);
  });
}

async function test() {
  try {
    const gridRes = await get('http://localhost:5000/api/grid-images');
    console.log('Public Grid Images Status:', gridRes.status);
    console.log('Public Grid Images Body Length:', gridRes.body.images?.length);

    const instRes = await get('http://localhost:5000/api/institutions');
    console.log('Public Institutions Status:', instRes.status);
    console.log('Public Institutions Body Length:', instRes.body.institutions?.length);
  } catch (err) {
    console.error('Error testing endpoints:', err.message);
  }
}

test();
