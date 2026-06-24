const { pool } = require('./db');

async function test() {
  try {
    const grids = await pool.query('SELECT COUNT(*) FROM grid_images');
    const insts = await pool.query('SELECT COUNT(*) FROM institutions');
    const sliders = await pool.query('SELECT COUNT(*) FROM slider_images');
    console.log('Grid Images Count:', grids.rows[0].count);
    console.log('Institutions Count:', insts.rows[0].count);
    console.log('Slider Images Count:', sliders.rows[0].count);
  } catch (err) {
    console.error('Error querying DB:', err.message);
  } finally {
    pool.end();
  }
}

test();
