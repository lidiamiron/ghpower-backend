const express = require("express");
const mysql = require("mysql2/promise");
const cors = require("cors");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const multer = require("multer");
const path = require("path");

require("dotenv").config();

const app = express();

app.use(
  cors({
    origin: ["https://gh-power.netlify.app", "http://localhost:5173"],
  })
);

app.use(express.json());
app.use("/uploads", express.static("uploads"));

const SECRET_KEY = process.env.JWT_SECRET || "ghpower_secret_key";

const db = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  port: process.env.DB_PORT,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
});

(async () => {
  try {
    const connection = await db.getConnection();
    console.log("MYSQL CONECTADO");
    connection.release();
  } catch (err) {
    console.error("ERROR MYSQL:", err);
  }
})();

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, "uploads/");
  },
  filename: (req, file, cb) => {
    cb(null, Date.now() + path.extname(file.originalname));
  },
});

const upload = multer({ storage });

function verifyToken(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    return res.status(401).json({ error: "Token requerido" });
  }

  const token = authHeader.split(" ")[1];

  try {
    const verified = jwt.verify(token, SECRET_KEY);
    req.admin = verified;
    next();
  } catch (err) {
    return res.status(403).json({ error: "Token inválido" });
  }
}

app.post("/api/admin/login", async (req, res) => {
  const { email, password } = req.body;

  try {
    const [result] = await db.query("SELECT * FROM admins WHERE email = ?", [
      email,
    ]);

    if (result.length === 0) {
      return res.status(401).json({ error: "Usuario no encontrado" });
    }

    const admin = result[0];
    const validPassword = await bcrypt.compare(password, admin.password);

    if (!validPassword) {
      return res.status(401).json({ error: "Contraseña incorrecta" });
    }

    const token = jwt.sign({ id: admin.id, email: admin.email }, SECRET_KEY, {
      expiresIn: "7d",
    });

    res.json({
      success: true,
      token,
      admin: { id: admin.id, email: admin.email },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error servidor" });
  }
});

app.post("/api/admin/register", async (req, res) => {
  const { fullName, email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: "Campos obligatorios" });
  }

  try {
    const [existing] = await db.query("SELECT * FROM admins WHERE email = ?", [
      email,
    ]);

    if (existing.length > 0) {
      return res.status(400).json({ error: "Usuario ya existe" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    await db.query(
      "INSERT INTO admins (email, password, full_name) VALUES (?, ?, ?)",
      [email, hashedPassword, fullName]
    );

    res.json({ success: true, message: "Usuario creado correctamente" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error creando usuario" });
  }
});

app.get("/api/productos", async (req, res) => {
  const { combustible, search, tipo } = req.query;

  let sql = "SELECT * FROM productos WHERE 1=1";
  const params = [];

  if (combustible && combustible !== "All") {
    sql += " AND LOWER(combustible) = LOWER(?)";
    params.push(combustible);
  }

  if (search) {
    sql += " AND (nombre LIKE ? OR descripcion LIKE ? OR slug LIKE ?)";
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }

  if (tipo === "4x1") {
    sql += " AND (nombre LIKE '%4X1%' OR slug LIKE '%4x1%')";
  }

  sql += " ORDER BY id DESC";

  try {
    const [results] = await db.query(sql, params);
    res.json(results);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error obteniendo productos" });
  }
});

app.get("/api/productos/:slug", async (req, res) => {
  try {
    const [result] = await db.query("SELECT * FROM productos WHERE slug = ?", [
      req.params.slug,
    ]);

    if (result.length === 0) {
      return res.status(404).json({ error: "Producto no encontrado" });
    }

    res.json(result[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error obteniendo producto" });
  }
});

app.get("/api/admin/productos", verifyToken, async (req, res) => {
  try {
    const [results] = await db.query(
      "SELECT * FROM productos ORDER BY id DESC"
    );
    res.json(results);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error obteniendo productos" });
  }
});

app.get("/api/admin/productos/:id", verifyToken, async (req, res) => {
  try {
    const [result] = await db.query("SELECT * FROM productos WHERE id = ?", [
      req.params.id,
    ]);

    if (result.length === 0) {
      return res.status(404).json({ error: "Producto no encontrado" });
    }

    res.json(result[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error obteniendo producto" });
  }
});

app.post(
  "/api/admin/productos",
  verifyToken,
  upload.single("imagen"),
  async (req, res) => {
    const { nombre, descripcion, slug, combustible } = req.body;
    const imagen = req.file ? req.file.filename : null;

    try {
      await db.query(
        "INSERT INTO productos (nombre, descripcion, slug, combustible, imagen) VALUES (?, ?, ?, ?, ?)",
        [nombre, descripcion, slug, combustible, imagen]
      );

      res.json({ success: true, message: "Producto creado" });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Error creando producto" });
    }
  }
);

app.put(
  "/api/admin/productos/:id",
  verifyToken,
  upload.single("imagen"),
  async (req, res) => {
    const { id } = req.params;
    const { nombre, descripcion, slug, combustible } = req.body;

    let sql =
      "UPDATE productos SET nombre = ?, descripcion = ?, slug = ?, combustible = ?";
    const params = [nombre, descripcion, slug, combustible];

    if (req.file) {
      sql += ", imagen = ?";
      params.push(req.file.filename);
    }

    sql += " WHERE id = ?";
    params.push(id);

    try {
      await db.query(sql, params);
      res.json({ success: true, message: "Producto actualizado" });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Error actualizando producto" });
    }
  }
);

app.delete("/api/admin/productos/:id", verifyToken, async (req, res) => {
  try {
    await db.query("DELETE FROM productos WHERE id = ?", [req.params.id]);
    res.json({ success: true, message: "Producto eliminado" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error eliminando producto" });
  }
});

app.get("/api/generadores", async (req, res) => {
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

  let sql = "SELECT * FROM generadores WHERE 1=1";
  const params = [];

  if (category && category !== "All") {
    sql += " AND category = ?";
    params.push(category);
  }

  if (marca_motor && marca_motor !== "All") {
    sql += " AND marca_motor = ?";
    params.push(marca_motor.toUpperCase());
  }

  if (frequencies && frequencies !== "All") {
    sql += " AND frequencies = ?";
    params.push(frequencies);
  }

  if (phase && phase !== "All") {
    sql += " AND phase = ?";
    params.push(phase);
  }

  if (fuel && fuel !== "All") {
    sql += " AND fuel = ?";
    params.push(fuel);
  }

  if (standby_kva && standby_kva !== "All") {
    sql += " AND standby_kva = ?";
    params.push(parseInt(standby_kva));
  }

  if (voltage && voltage !== "All") {
    sql += " AND voltage LIKE ?";
    params.push(`%${voltage}%`);
  }

  if (engine_model && engine_model !== "All") {
    sql += " AND engine_model = ?";
    params.push(engine_model);
  }

  if (search) {
    sql += " AND (engine_model LIKE ? OR marca_motor LIKE ?)";
    params.push(`%${search}%`, `%${search}%`);
  }

  sql += " ORDER BY standby_kva ASC";

  try {
    const [results] = await db.query(sql, params);
    res.json(results);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error obteniendo generadores" });
  }
});

app.get("/api/admin/generadores", verifyToken, async (req, res) => {
  try {
    const [results] = await db.query(
      "SELECT * FROM generadores ORDER BY id DESC"
    );
    res.json(results);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error obteniendo generadores" });
  }
});

app.get("/api/admin/generadores/:id", verifyToken, async (req, res) => {
  try {
    const [result] = await db.query("SELECT * FROM generadores WHERE id = ?", [
      req.params.id,
    ]);

    if (result.length === 0) {
      return res.status(404).json({ error: "Generador no encontrado" });
    }

    res.json(result[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error obteniendo generador" });
  }
});

app.post("/api/admin/generadores", verifyToken, async (req, res) => {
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

  try {
    await db.query(
      "INSERT INTO generadores (category, marca_motor, engine_model, standby_kva, voltage, frequencies, phase, fuel, imagen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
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
      ]
    );

    res.json({ success: true, message: "Generador creado" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error creando generador" });
  }
});

app.put("/api/admin/generadores/:id", verifyToken, async (req, res) => {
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

  try {
    await db.query(
      "UPDATE generadores SET category = ?, marca_motor = ?, engine_model = ?, standby_kva = ?, voltage = ?, frequencies = ?, phase = ?, fuel = ?, imagen = ? WHERE id = ?",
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
      ]
    );

    res.json({ success: true, message: "Generador actualizado" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error editando generador" });
  }
});

app.delete("/api/admin/generadores/:id", verifyToken, async (req, res) => {
  try {
    await db.query("DELETE FROM generadores WHERE id = ?", [req.params.id]);
    res.json({ success: true, message: "Generador eliminado" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error eliminando generador" });
  }
});

app.post("/api/contactos", async (req, res) => {
  const { nombre, email, telefono, mensaje } = req.body;

  if (!nombre || !email || !mensaje) {
    return res
      .status(400)
      .json({ error: "Nombre, email y mensaje son obligatorios" });
  }

  try {
    await db.query(
      "INSERT INTO contactos (nombre, email, telefono, mensaje) VALUES (?, ?, ?, ?)",
      [nombre, email, telefono, mensaje]
    );

    res
      .status(201)
      .json({ success: true, message: "Mensaje enviado correctamente" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error guardando contacto" });
  }
});

app.get("/api/contactos", verifyToken, async (req, res) => {
  try {
    const [results] = await db.query(
      "SELECT * FROM contactos ORDER BY created_at DESC"
    );
    res.json(results);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error obteniendo contactos" });
  }
});

app.delete("/api/contactos/:id", verifyToken, async (req, res) => {
  try {
    await db.query("DELETE FROM contactos WHERE id = ?", [req.params.id]);
    res.json({ success: true, message: "Contacto eliminado" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error eliminando contacto" });
  }
});

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`🚀 SERVIDOR CORRIENDO EN PUERTO ${PORT}`);
});
