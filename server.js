const express = require("express");
const mysql = require("mysql2");
const cors = require("cors");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const multer = require("multer");
const path = require("path");

const app = express();

app.use(
  cors({
    origin: ["https://gh-power.netlify.app", "http://localhost:5173"],
  })
);

app.use(express.json());

app.use("/uploads", express.static("uploads"));

const SECRET_KEY = process.env.JWT_SECRET || "ghpower_secret_key";

require("dotenv").config();

const db = mysql.createConnection({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  port: process.env.DB_PORT,
});

db.connect((err) => {
  if (err) {
    console.log("ERROR MYSQL:", err);
  } else {
    console.log("MYSQL CONECTADO");
  }
});

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, "uploads/");
  },

  filename: (req, file, cb) => {
    cb(null, Date.now() + path.extname(file.originalname));
  },
});

const upload = multer({
  storage,
});

function verifyToken(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    return res.status(401).json({
      error: "Token requerido",
    });
  }

  const token = authHeader.split(" ")[1];

  try {
    const verified = jwt.verify(token, SECRET_KEY);

    req.admin = verified;

    next();
  } catch (err) {
    return res.status(403).json({
      error: "Token inválido",
    });
  }
}

app.post("/api/admin/login", (req, res) => {
  const { email, password } = req.body;

  const sql = `
    SELECT * FROM admins
    WHERE email = ?
  `;

  db.query(sql, [email], async (err, result) => {
    if (err) {
      return res.status(500).json({
        error: "Error servidor",
      });
    }

    if (result.length === 0) {
      return res.status(401).json({
        error: "Usuario no encontrado",
      });
    }

    const admin = result[0];

    const validPassword = await bcrypt.compare(password, admin.password);

    if (!validPassword) {
      return res.status(401).json({
        error: "Contraseña incorrecta",
      });
    }

    const token = jwt.sign(
      {
        id: admin.id,
        email: admin.email,
      },
      SECRET_KEY,
      {
        expiresIn: "7d",
      }
    );

    res.json({
      success: true,
      token,
      admin: {
        id: admin.id,
        email: admin.email,
      },
    });
  });
});

app.get("/api/productos", (req, res) => {
  const { combustible, search, tipo } = req.query;

  let sql = `
    SELECT * FROM productos
    WHERE 1=1
  `;

  const params = [];

  if (combustible && combustible !== "All") {
    sql += ` AND LOWER(combustible) = LOWER(?)`;

    params.push(combustible);
  }

  if (search) {
    sql += `
      AND (
        nombre LIKE ?
        OR descripcion LIKE ?
        OR slug LIKE ?
      )
    `;

    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }

  if (tipo === "4x1") {
    sql += `
      AND (
        nombre LIKE '%4X1%'
        OR slug LIKE '%4x1%'
      )
    `;
  }

  sql += ` ORDER BY id DESC`;

  db.query(sql, params, (err, results) => {
    if (err) {
      console.error(err);

      return res.status(500).json(err);
    }

    res.json(results);
  });
});

app.get("/api/productos/:slug", (req, res) => {
  const { slug } = req.params;

  const sql = `
    SELECT * FROM productos
    WHERE slug = ?
  `;

  db.query(sql, [slug], (err, result) => {
    if (err) {
      return res.status(500).json(err);
    }

    if (result.length === 0) {
      return res.status(404).json({
        error: "Producto no encontrado",
      });
    }

    res.json(result[0]);
  });
});

app.get("/api/admin/productos", verifyToken, (req, res) => {
  const sql = `
    SELECT * FROM productos
    ORDER BY id DESC
  `;

  db.query(sql, (err, results) => {
    if (err) {
      return res.status(500).json({
        error: "Error obteniendo productos",
      });
    }

    res.json(results);
  });
});

app.get("/api/admin/productos/:id", verifyToken, (req, res) => {
  const { id } = req.params;

  const sql = `
    SELECT * FROM productos
    WHERE id = ?
  `;

  db.query(sql, [id], (err, result) => {
    if (err) {
      return res.status(500).json(err);
    }

    if (result.length === 0) {
      return res.status(404).json({
        error: "Producto no encontrado",
      });
    }

    res.json(result[0]);
  });
});

app.post(
  "/api/admin/productos",
  verifyToken,
  upload.single("imagen"),
  (req, res) => {
    const { nombre, descripcion, slug, combustible } = req.body;

    const imagen = req.file ? req.file.filename : null;

    const sql = `
      INSERT INTO productos
      (
        nombre,
        descripcion,
        slug,
        combustible,
        imagen
      )
      VALUES (?, ?, ?, ?, ?)
    `;

    db.query(
      sql,
      [nombre, descripcion, slug, combustible, imagen],
      (err, result) => {
        if (err) {
          console.error(err);

          return res.status(500).json({
            error: "Error creando producto",
          });
        }

        res.json({
          success: true,
          message: "Producto creado",
        });
      }
    );
  }
);

app.put(
  "/api/admin/productos/:id",
  verifyToken,
  upload.single("imagen"),
  (req, res) => {
    const { id } = req.params;

    const { nombre, descripcion, slug, combustible } = req.body;

    let sql = `
      UPDATE productos
      SET
        nombre = ?,
        descripcion = ?,
        slug = ?,
        combustible = ?
    `;

    const params = [nombre, descripcion, slug, combustible];

    if (req.file) {
      sql += `, imagen = ?`;

      params.push(req.file.filename);
    }

    sql += ` WHERE id = ?`;

    params.push(id);

    db.query(sql, params, (err, result) => {
      if (err) {
        console.error(err);

        return res.status(500).json({
          error: "Error actualizando producto",
        });
      }

      res.json({
        success: true,
        message: "Producto actualizado",
      });
    });
  }
);

app.delete("/api/admin/productos/:id", verifyToken, (req, res) => {
  const { id } = req.params;

  const sql = `
      DELETE FROM productos
      WHERE id = ?
    `;

  db.query(sql, [id], (err, result) => {
    if (err) {
      console.error(err);

      return res.status(500).json({
        error: "Error eliminando producto",
      });
    }

    res.json({
      success: true,
      message: "Producto eliminado",
    });
  });
});

app.get("/api/generadores", (req, res) => {
  const {
    category,
    marca_motor,
    frequencies,
    phase,
    fuel,
    standby_kva,
    voltage,
    engine_model,
    search,
  } = req.query;

  let sql = `
    SELECT * FROM generadores
    WHERE 1=1
  `;

  const params = [];

  if (category && category !== "All") {
    sql += ` AND category = ?`;

    params.push(category);
  }

  if (marca_motor && marca_motor !== "All") {
    sql += ` AND marca_motor = ?`;

    params.push(marca_motor.toUpperCase());
  }

  if (frequencies && frequencies !== "All") {
    sql += ` AND frequencies = ?`;

    params.push(frequencies);
  }

  if (phase && phase !== "All") {
    sql += ` AND phase = ?`;

    params.push(phase);
  }

  if (fuel && fuel !== "All") {
    sql += ` AND fuel = ?`;

    params.push(fuel);
  }

  if (standby_kva && standby_kva !== "All") {
    sql += ` AND standby_kva = ?`;

    params.push(parseInt(standby_kva));
  }

  if (voltage && voltage !== "All") {
    sql += ` AND voltage LIKE ?`;

    params.push(`%${voltage}%`);
  }

  if (engine_model && engine_model !== "All") {
    sql += ` AND engine_model = ?`;

    params.push(engine_model);
  }

  if (search) {
    const like = `%${search}%`;

    sql += `
      AND (
        engine_model LIKE ?
        OR marca_motor LIKE ?
      )
    `;

    params.push(like, like);
  }

  sql += ` ORDER BY standby_kva ASC`;

  db.query(sql, params, (err, results) => {
    if (err) {
      console.error(err);

      return res.status(500).json({
        error: err.message,
      });
    }

    res.json(results);
  });
});

app.get("/api/admin/generadores", verifyToken, (req, res) => {
  const sql = `
    SELECT * FROM generadores
    ORDER BY id DESC
  `;

  db.query(sql, (err, results) => {
    if (err) {
      return res.status(500).json({
        error: "Error obteniendo generadores",
      });
    }

    res.json(results);
  });
});

app.get("/api/admin/generadores/:id", verifyToken, (req, res) => {
  const { id } = req.params;

  const sql = `
    SELECT * FROM generadores
    WHERE id = ?
  `;

  db.query(sql, [id], (err, result) => {
    if (err) {
      return res.status(500).json(err);
    }

    if (result.length === 0) {
      return res.status(404).json({
        error: "Generador no encontrado",
      });
    }

    res.json(result[0]);
  });
});

app.post("/api/admin/generadores", verifyToken, (req, res) => {
  const {
    category,
    marca_motor,
    engine_model,
    standby_kva,
    voltage,
    frequencies,
    phase,
    fuel,
    imagen,
  } = req.body;

  const sql = `
      INSERT INTO generadores
      (
        category,
        marca_motor,
        engine_model,
        standby_kva,
        voltage,
        frequencies,
        phase,
        fuel,
        imagen
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

  db.query(
    sql,
    [
      category,
      marca_motor,
      engine_model,
      standby_kva,
      voltage,
      frequencies,
      phase,
      fuel,
      imagen,
    ],
    (err, result) => {
      if (err) {
        console.error(err);

        return res.status(500).json({
          error: "Error creando generador",
        });
      }

      res.json({
        success: true,
        message: "Generador creado",
      });
    }
  );
});

app.put("/api/admin/generadores/:id", verifyToken, (req, res) => {
  const { id } = req.params;

  const {
    category,
    marca_motor,
    engine_model,
    standby_kva,
    voltage,
    frequencies,
    phase,
    fuel,
    imagen,
  } = req.body;

  const sql = `
      UPDATE generadores
      SET
        category = ?,
        marca_motor = ?,
        engine_model = ?,
        standby_kva = ?,
        voltage = ?,
        frequencies = ?,
        phase = ?,
        fuel = ?,
        imagen = ?
      WHERE id = ?
    `;

  db.query(
    sql,
    [
      category,
      marca_motor,
      engine_model,
      standby_kva,
      voltage,
      frequencies,
      phase,
      fuel,
      imagen,
      id,
    ],
    (err, result) => {
      if (err) {
        console.error(err);

        return res.status(500).json({
          error: "Error editando generador",
        });
      }

      res.json({
        success: true,
        message: "Generador actualizado",
      });
    }
  );
});

app.delete("/api/admin/generadores/:id", verifyToken, (req, res) => {
  const { id } = req.params;

  const sql = `
      DELETE FROM generadores
      WHERE id = ?
    `;

  db.query(sql, [id], (err, result) => {
    if (err) {
      console.error(err);

      return res.status(500).json({
        error: "Error eliminando generador",
      });
    }

    res.json({
      success: true,
      message: "Generador eliminado",
    });
  });
});

app.post("/api/contactos", (req, res) => {
  const { nombre, email, telefono, mensaje } = req.body;

  if (!nombre || !email || !mensaje) {
    return res.status(400).json({
      error: "Nombre, email y mensaje son obligatorios",
    });
  }

  const sql = `
    INSERT INTO contactos
    (
      nombre,
      email,
      telefono,
      mensaje
    )
    VALUES (?, ?, ?, ?)
  `;

  db.query(sql, [nombre, email, telefono, mensaje], (err, result) => {
    if (err) {
      console.error(err);

      return res.status(500).json({
        error: "Error guardando contacto",
      });
    }

    res.status(201).json({
      success: true,
      message: "Mensaje enviado correctamente",
    });
  });
});

app.get("/api/contactos", verifyToken, (req, res) => {
  const sql = `
      SELECT * FROM contactos
      ORDER BY created_at DESC
    `;

  db.query(sql, (err, results) => {
    if (err) {
      console.error(err);

      return res.status(500).json({
        error: "Error obteniendo contactos",
      });
    }

    res.json(results);
  });
});

app.delete("/api/contactos/:id", verifyToken, (req, res) => {
  const { id } = req.params;

  const sql = `
      DELETE FROM contactos
      WHERE id = ?
    `;

  db.query(sql, [id], (err, result) => {
    if (err) {
      return res.status(500).json({
        error: "Error eliminando contacto",
      });
    }

    res.json({
      success: true,
      message: "Contacto eliminado",
    });
  });
});

app.listen(5000, () => {
  console.log(
    "🚀 SERVIDOR CORRIENDO EN http://https://ghpower-backend-production.up.railway.app"
  );
});
