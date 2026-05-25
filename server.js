const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = 3000;

app.use(cors());
app.use(express.json());
app.use(express.static('public'));

const db = new sqlite3.Database('./acoustic_game.db', (err) => {
  if (err) {
    console.error('数据库连接错误:', err.message);
  } else {
    console.log('已连接到SQLite数据库');
    initDatabase();
  }
});

const DB_VERSION = 2;

function normalizePhase(phase) {
  return ((phase % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
}

function initDatabase() {
  db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS array_config (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      transducer_count INTEGER NOT NULL,
      frequency REAL NOT NULL DEFAULT 40000,
      center_frequency REAL DEFAULT 40000,
      bandwidth REAL DEFAULT 1000,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS transducer_params (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      config_id INTEGER NOT NULL,
      transducer_index INTEGER NOT NULL,
      amplitude REAL NOT NULL DEFAULT 1.0,
      phase REAL NOT NULL DEFAULT 0.0,
      x REAL NOT NULL,
      y REAL NOT NULL,
      phase_group INTEGER DEFAULT 0,
      is_active BOOLEAN DEFAULT 1,
      gain REAL DEFAULT 1.0,
      FOREIGN KEY (config_id) REFERENCES array_config(id) ON DELETE CASCADE
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS preset_tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      config_id INTEGER NOT NULL,
      tag TEXT NOT NULL,
      FOREIGN KEY (config_id) REFERENCES array_config(id) ON DELETE CASCADE
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS game_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      player_name TEXT DEFAULT '匿名玩家',
      start_time DATETIME DEFAULT CURRENT_TIMESTAMP,
      end_time DATETIME,
      success BOOLEAN DEFAULT 0,
      final_score REAL DEFAULT 0,
      config_id INTEGER,
      duration_ms INTEGER,
      FOREIGN KEY (config_id) REFERENCES array_config(id) ON DELETE SET NULL
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS particle_trajectories (
      record_id INTEGER PRIMARY KEY,
      path_x BLOB NOT NULL,
      path_y BLOB NOT NULL,
      point_count INTEGER NOT NULL,
      sample_rate INTEGER DEFAULT 1,
      FOREIGN KEY (record_id) REFERENCES game_records(id) ON DELETE CASCADE
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS control_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      record_id INTEGER NOT NULL,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      transducer_index INTEGER NOT NULL,
      amplitude REAL NOT NULL,
      phase REAL NOT NULL,
      phase_normalized REAL NOT NULL,
      change_type TEXT DEFAULT 'manual',
      FOREIGN KEY (record_id) REFERENCES game_records(id) ON DELETE CASCADE
    )`);

    db.run(`CREATE UNIQUE INDEX IF NOT EXISTS idx_transducer_unique ON transducer_params(config_id, transducer_index)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_transducer_phase ON transducer_params(config_id, phase_group, transducer_index)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_transducer_amplitude ON transducer_params(config_id, amplitude DESC)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_transducer_active ON transducer_params(config_id, is_active, transducer_index)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_game_success ON game_records(success, final_score DESC)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_game_time ON game_records(end_time DESC)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_game_config ON game_records(config_id, end_time DESC)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_control_record ON control_logs(record_id, timestamp DESC)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_control_transducer ON control_logs(transducer_index, timestamp DESC)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_preset_tags ON preset_tags(tag, config_id)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_config_name ON array_config(name COLLATE NOCASE)`);

    db.run(`PRAGMA journal_mode = WAL`);
    db.run(`PRAGMA synchronous = NORMAL`);
    db.run(`PRAGMA cache_size = -20000`);
    db.run(`PRAGMA temp_store = MEMORY`);
    db.run(`PRAGMA mmap_size = 30000000000`);
    db.run(`PRAGMA optimize`);
  });
}

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/api/configs', (req, res) => {
  const { tag, search, limit = 50 } = req.query;
  let query = 'SELECT * FROM array_config WHERE 1=1';
  let params = [];
  
  if (search) {
    query += ' AND name LIKE ?';
    params.push(`%${search}%`);
  }
  
  query += ' ORDER BY updated_at DESC LIMIT ?';
  params.push(parseInt(limit));
  
  db.all(query, params, (err, rows) => {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    res.json(rows);
  });
});

app.post('/api/configs', (req, res) => {
  const { name, transducer_count = 16, frequency = 40000, tags = [] } = req.body;
  
  db.serialize(() => {
    db.run('BEGIN TRANSACTION');
    
    db.run(
      'INSERT INTO array_config (name, transducer_count, frequency) VALUES (?, ?, ?)',
      [name, transducer_count, frequency],
      function(err) {
        if (err) {
          db.run('ROLLBACK');
          res.status(500).json({ error: err.message });
          return;
        }
        
        const configId = this.lastID;
        const spacing = 0.0085;
        const stmt = db.prepare(
          'INSERT OR REPLACE INTO transducer_params (config_id, transducer_index, amplitude, phase, x, y, phase_group, is_active, gain) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        
        for (let i = 0; i < transducer_count; i++) {
          const row = Math.floor(i / 4);
          const col = i % 4;
          const x = -1.5 * spacing + col * spacing;
          const y = -1.5 * spacing + row * spacing;
          stmt.run([configId, i, 1.0, 0.0, x, y, 0, 1, 1.0]);
        }
        
        stmt.finalize((err) => {
          if (err) {
            db.run('ROLLBACK');
            res.status(500).json({ error: err.message });
            return;
          }
          
          if (tags && tags.length > 0) {
            const tagStmt = db.prepare('INSERT INTO preset_tags (config_id, tag) VALUES (?, ?)');
            tags.forEach(tag => tagStmt.run([configId, tag]));
            tagStmt.finalize();
          }
          
          db.run('COMMIT', (err) => {
            if (err) {
              db.run('ROLLBACK');
              res.status(500).json({ error: err.message });
              return;
            }
            res.json({ id: configId });
          });
        });
      }
    );
  });
});

app.get('/api/configs/:id/transducers', (req, res) => {
  const { active_only, phase_group } = req.query;
  let query = 'SELECT transducer_index, amplitude, phase, x, y, phase_group, is_active, gain FROM transducer_params WHERE config_id = ?';
  let params = [req.params.id];
  
  if (active_only === 'true') {
    query += ' AND is_active = 1';
  }
  if (phase_group !== undefined) {
    query += ' AND phase_group = ?';
    params.push(parseInt(phase_group));
  }
  
  query += ' ORDER BY transducer_index';
  
  db.all(query, params, (err, rows) => {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    res.json(rows);
  });
});

app.put('/api/configs/:id/transducers', (req, res) => {
  const configId = req.params.id;
  const { updates } = req.body;
  
  if (!updates || updates.length === 0) {
    res.json({ success: true, updated: 0 });
    return;
  }
  
  db.serialize(() => {
    db.run('BEGIN TRANSACTION');
    const stmt = db.prepare(
      'UPDATE transducer_params SET amplitude = ?, phase = ?, phase_group = ?, is_active = ?, gain = ?, updated_at = CURRENT_TIMESTAMP WHERE config_id = ? AND transducer_index = ?'
    );
    
    let count = 0;
    updates.forEach(u => {
      const normalizedPhase = normalizePhase(u.phase);
      stmt.run([
        Math.max(0, Math.min(1, u.amplitude || 1.0)),
        normalizedPhase,
        u.phase_group || 0,
        u.is_active !== undefined ? u.is_active : 1,
        Math.max(0, Math.min(2, u.gain || 1.0)),
        configId,
        u.index
      ]);
      count++;
    });
    
    stmt.finalize((err) => {
      if (err) {
        db.run('ROLLBACK');
        res.status(500).json({ error: err.message });
        return;
      }
      
      db.run('UPDATE array_config SET updated_at = CURRENT_TIMESTAMP WHERE id = ?', [configId]);
      
      db.run('COMMIT', (err) => {
        if (err) {
          db.run('ROLLBACK');
          res.status(500).json({ error: err.message });
          return;
        }
        res.json({ success: true, updated: count });
      });
    });
  });
});

app.get('/api/configs/:id/transducers/fast', (req, res) => {
  db.all(
    'SELECT transducer_index, amplitude, phase FROM transducer_params WHERE config_id = ? AND is_active = 1 ORDER BY transducer_index',
    [req.params.id],
    (err, rows) => {
      if (err) {
        res.status(500).json({ error: err.message });
        return;
      }
      res.json(rows);
    }
  );
});

app.post('/api/configs/:id/phase-group', (req, res) => {
  const configId = req.params.id;
  const { group_index, phase_offset } = req.body;
  const normalizedPhase = normalizePhase(phase_offset);
  
  db.run(
    'UPDATE transducer_params SET phase = (phase + ?) % (2 * PI()) WHERE config_id = ? AND phase_group = ?',
    [normalizedPhase, configId, group_index],
    function(err) {
      if (err) {
        res.status(500).json({ error: err.message });
        return;
      }
      res.json({ success: true, updated: this.changes });
    }
  );
});

app.delete('/api/configs/:id', (req, res) => {
  db.run('DELETE FROM array_config WHERE id = ?', [req.params.id], function(err) {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    res.json({ success: true, deleted: this.changes });
  });
});

app.post('/api/games/start', (req, res) => {
  const { player_name } = req.body;
  db.run(
    'INSERT INTO game_records (player_name) VALUES (?)',
    [player_name || '匿名玩家'],
    function(err) {
      if (err) {
        res.status(500).json({ error: err.message });
        return;
      }
      res.json({ record_id: this.lastID });
    }
  );
});

app.post('/api/games/:id/end', (req, res) => {
  const { success, particle_path, final_score } = req.body;
  const recordId = req.params.id;

  db.serialize(() => {
    db.run('BEGIN TRANSACTION');

    db.run(
      'UPDATE game_records SET end_time = CURRENT_TIMESTAMP, success = ?, final_score = ? WHERE id = ?',
      [success ? 1 : 0, final_score, recordId],
      function(err) {
        if (err) {
          db.run('ROLLBACK');
          res.status(500).json({ error: err.message });
          return;
        }
      }
    );

    if (particle_path && particle_path.length > 0) {
      const xBuffer = Buffer.from(new Float32Array(particle_path.map(p => p.x)).buffer);
      const yBuffer = Buffer.from(new Float32Array(particle_path.map(p => p.y)).buffer);
      
      db.run(
        'INSERT OR REPLACE INTO particle_trajectories (record_id, path_x, path_y, point_count) VALUES (?, ?, ?, ?)',
        [recordId, xBuffer, yBuffer, particle_path.length],
        function(err) {
          if (err) {
            db.run('ROLLBACK');
            res.status(500).json({ error: err.message });
            return;
          }
        }
      );
    }

    db.run('COMMIT', function(err) {
      if (err) {
        db.run('ROLLBACK');
        res.status(500).json({ error: err.message });
        return;
      }
      res.json({ success: true });
    });
  });
});

app.post('/api/games/:id/log', (req, res) => {
  const { transducer_index, amplitude, phase, change_type = 'manual' } = req.body;
  const normalizedPhase = normalizePhase(phase);
  
  db.run(
    'INSERT INTO control_logs (record_id, transducer_index, amplitude, phase, phase_normalized, change_type) VALUES (?, ?, ?, ?, ?, ?)',
    [req.params.id, transducer_index, amplitude, phase, normalizedPhase, change_type],
    function(err) {
      if (err) {
        res.status(500).json({ error: err.message });
        return;
      }
      res.json({ success: true, id: this.lastID });
    }
  );
});

app.post('/api/games/:id/log/batch', (req, res) => {
  const logs = req.body.logs;
  if (!logs || logs.length === 0) {
    res.json({ success: true, inserted: 0 });
    return;
  }

  db.serialize(() => {
    db.run('BEGIN TRANSACTION');
    const stmt = db.prepare(
      'INSERT INTO control_logs (record_id, transducer_index, amplitude, phase, phase_normalized, change_type) VALUES (?, ?, ?, ?, ?, ?)'
    );
    
    logs.forEach(log => {
      const normalizedPhase = normalizePhase(log.phase);
      stmt.run([req.params.id, log.transducer_index, log.amplitude, log.phase, normalizedPhase, log.change_type || 'batch']);
    });
    
    stmt.finalize((err) => {
      if (err) {
        db.run('ROLLBACK');
        res.status(500).json({ error: err.message });
        return;
      }
      
      db.run('COMMIT', (err) => {
        if (err) {
          db.run('ROLLBACK');
          res.status(500).json({ error: err.message });
          return;
        }
        res.json({ success: true, inserted: logs.length });
      });
    });
  });
});

app.get('/api/stats/performance', (req, res) => {
  db.serialize(() => {
    db.get('SELECT COUNT(*) as config_count FROM array_config', (err1, r1) => {
      db.get('SELECT COUNT(*) as param_count FROM transducer_params', (err2, r2) => {
        db.get('SELECT COUNT(*) as game_count FROM game_records', (err3, r3) => {
          db.get('SELECT COUNT(*) as log_count FROM control_logs', (err4, r4) => {
            res.json({
              db_version: DB_VERSION,
              configs: r1?.config_count || 0,
              transducers: r2?.param_count || 0,
              games: r3?.game_count || 0,
              logs: r4?.log_count || 0,
              indexes: 12,
              performance: {
                cache_size: '20MB',
                journal_mode: 'WAL',
                concurrent_support: true
              }
            });
          });
        });
      });
    });
  });
});

app.get('/api/games/records', (req, res) => {
  db.all('SELECT * FROM game_records ORDER BY end_time DESC LIMIT 20', [], (err, rows) => {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    res.json(rows);
  });
});

app.get('/api/games/:id/trajectory', (req, res) => {
  db.get('SELECT * FROM particle_trajectories WHERE record_id = ?', [req.params.id], (err, row) => {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    
    if (!row) {
      res.json({ path: [], point_count: 0 });
      return;
    }
    
    const xArray = Array.from(new Float32Array(row.path_x.buffer));
    const yArray = Array.from(new Float32Array(row.path_y.buffer));
    
    const path = xArray.map((x, i) => ({ x, y: yArray[i] }));
    
    res.json({ path, point_count: row.point_count });
  });
});

app.get('/api/configs/:id/transducers/fast', (req, res) => {
  db.all(
    'SELECT transducer_index, amplitude, phase, x, y FROM transducer_params WHERE config_id = ? ORDER BY transducer_index',
    [req.params.id],
    (err, rows) => {
      if (err) {
        res.status(500).json({ error: err.message });
        return;
      }
      res.json(rows);
    }
  );
});

app.listen(PORT, () => {
  console.log(`服务器运行在 http://localhost:${PORT}`);
});
