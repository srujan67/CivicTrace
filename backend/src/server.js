require('./config/env');
const app = require('./app');
const pool = require('./config/database');

const port = Number(process.env.PORT || 4000);

pool.query('SELECT 1')
  .then(() => {
    app.listen(port, () => console.log(`CivicTrace API listening on http://localhost:${port}`));
  })
  .catch(err => {
    console.error(`Database unavailable: ${err.message}`);
    process.exit(1);
  });
