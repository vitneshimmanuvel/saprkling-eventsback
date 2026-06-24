const http = require('http');

function post(url, body) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const req = http.request({
      hostname: urlObj.hostname,
      port: urlObj.port,
      path: urlObj.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      }
    }, (res) => {
      let data = '';
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(data) }));
    });
    req.on('error', reject);
    req.write(JSON.stringify(body));
    req.end();
  });
}

function getWithAuth(url, token) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    http.get({
      hostname: urlObj.hostname,
      port: urlObj.port,
      path: urlObj.pathname,
      headers: {
        'Authorization': `Bearer ${token}`
      }
    }, (res) => {
      let data = '';
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(data) }));
    }).on('error', reject);
  });
}

async function test() {
  try {
    // 1. Login
    const loginRes = await post('http://localhost:5000/api/admin/login', {
      username: 'admin',
      password: 'sparkling@123'
    });
    console.log('Login Status:', loginRes.status);
    const token = loginRes.body.token;
    if (!token) {
      console.error('Failed to get token:', loginRes.body);
      return;
    }

    // 2. Fetch admin grid images
    const gridRes = await getWithAuth('http://localhost:5000/api/admin/grid-images', token);
    console.log('Admin Grid Images Status:', gridRes.status);
    console.log('Admin Grid Images Body:', gridRes.body);

    // 3. Fetch admin institutions
    const instRes = await getWithAuth('http://localhost:5000/api/admin/institutions', token);
    console.log('Admin Institutions Status:', instRes.status);
    console.log('Admin Institutions Body:', instRes.body);

  } catch (err) {
    console.error('Error testing admin endpoints:', err.message);
  }
}

test();
