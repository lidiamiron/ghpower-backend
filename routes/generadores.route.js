// routes/generadores.route.js
const express = require("express");
const router = express.Router();
const db = require("../db");

router.get("/cummins", (req, res) => {
  const { frequency } = req.query;

  let sql = `
    SELECT 
      modelo_motor,
      prime_power_kw,
      prime_power_kva,
      standby_kw,
      standby_kva,
      engine_model,
      frequencies,
      voltage,
      phase
    FROM generadores
    WHERE marca_motor = 'CUMMINS'
  `;

  const params = [];

  if (frequency) {
    sql += ` AND frequencies = ?`;
    params.push(frequency);
  }

  sql += ` ORDER BY standby_kva ASC`;

  db.query(sql, params, (err, results) => {
    if (err) {
      console.error("Error al consultar generadores:", err);
      return res.status(500).json({ error: "Error interno del servidor" });
    }
    res.json(results);
  });
});

module.exports = router;
