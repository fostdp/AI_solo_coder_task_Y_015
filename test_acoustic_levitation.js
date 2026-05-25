const assert = require('assert');
const fs = require('fs');
const sqlite3 = require('sqlite3').verbose();

console.log('='.repeat(70));
console.log('🔬 声悬浮粒子操控系统 - 全面测试套件');
console.log('='.repeat(70));
console.log('');

const SPEED_OF_SOUND = 343;
const FREQUENCY = 40000;
const WAVELENGTH = SPEED_OF_SOUND / FREQUENCY;
const PARTICLE_MASS = 0.001;
const GRAVITY = 9.8;
const DAMPING = 0.95;

class Transducer {
  constructor(x, y, amplitude = 1.0, phase = 0) {
    this.x = x;
    this.y = y;
    this.amplitude = amplitude;
    this.phase = phase;
  }
  setAmplitude(amplitude) {
    this.amplitude = Math.max(0, Math.min(1, amplitude));
  }
  setPhase(phase) {
    this.phase = phase % (2 * Math.PI);
  }
}

class AcousticField {
  constructor(transducers) {
    this.transducers = transducers;
  }
  calculatePressure(x, y) {
    let real = 0;
    let imag = 0;
    for (const t of this.transducers) {
      const dx = x - t.x;
      const dy = y - t.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      if (distance < 0.0001) continue;
      const phase = (2 * Math.PI / WAVELENGTH) * distance + t.phase;
      const amplitude = t.amplitude / distance;
      real += amplitude * Math.cos(phase);
      imag += amplitude * Math.sin(phase);
    }
    return Math.sqrt(real * real + imag * imag);
  }
  calculateGradient(x, y, h = 0.0001) {
    const pCenter = this.calculatePressure(x, y);
    const pX = this.calculatePressure(x + h, y);
    const pY = this.calculatePressure(x, y + h);
    return {
      dx: (pX - pCenter) / h,
      dy: (pY - pCenter) / h
    };
  }
  isStable(x, y, threshold = 0.3) {
    const pressure = this.calculatePressure(x, y);
    const grad = this.calculateGradient(x, y);
    const gradMag = Math.sqrt(grad.dx * grad.dx + grad.dy * grad.dy);
    return pressure > threshold && gradMag < 10000;
  }
}

class Particle {
  constructor(x, y, radius = 0.002) {
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.radius = radius;
  }
  update(force, dt = 0.016) {
    const ax = force.x / PARTICLE_MASS;
    const ay = force.y / PARTICLE_MASS;
    this.vx += ax * dt;
    this.vy += ay * dt;
    this.vx *= DAMPING;
    this.vy *= DAMPING;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
  }
}

function createTransducerArray(rows, cols, spacing = WAVELENGTH * 0.5) {
  const transducers = [];
  const startX = -((cols - 1) * spacing) / 2;
  const startY = -((rows - 1) * spacing) / 2;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = startX + col * spacing;
      const y = startY + row * spacing;
      transducers.push(new Transducer(x, y));
    }
  }
  return transducers;
}

let testResults = [];

function logTestResult(testName, passed, message) {
  testResults.push({ testName, passed, message });
  const status = passed ? '✅ PASS' : '❌ FAIL';
  console.log(`${status}: ${testName}`);
  if (message) {
    console.log(`   ${message}`);
  }
  console.log('');
}

console.log('📋 测试 1: 对称阵列中心稳定声阱验证');
console.log('-'.repeat(50));

try {
  const transducers = createTransducerArray(4, 4);
  const field = new AcousticField(transducers);
  
  const centerPressure = field.calculatePressure(0, 0);
  const isCenterStable = field.isStable(0, 0);
  
  const testPoints = [
    { x: 0, y: 0, name: '中心' },
    { x: 0.002, y: 0, name: '中心右' },
    { x: -0.002, y: 0, name: '中心左' },
    { x: 0, y: 0.002, name: '中心上' },
    { x: 0, y: -0.002, name: '中心下' }
  ];
  
  let pressureProfile = testPoints.map(p => ({
    ...p,
    pressure: field.calculatePressure(p.x, p.y)
  }));
  
  const centerPressureVal = pressureProfile[0].pressure;
  const isLocalMax = pressureProfile.every((p, i) => i === 0 || p.pressure <= centerPressureVal);
  
  console.log('  声压分布:');
  pressureProfile.forEach(p => {
    console.log(`    ${p.name}: ${p.pressure.toFixed(4)}`);
  });
  
  logTestResult(
    '对称阵列中心声压局部最大值',
    isLocalMax,
    `中心声压: ${centerPressureVal.toFixed(4)}, 周围点声压不高于中心`
  );
  
  logTestResult(
    '中心区域稳定性',
    isCenterStable,
    `中心稳定性: ${isCenterStable ? '稳定' : '不稳定'}, 阈值: 0.3`
  );
  
  let stableRegionCount = 0;
  const scanStep = 0.001;
  const scanRange = 0.02;
  for (let y = -scanRange; y <= scanRange; y += scanStep) {
    for (let x = -scanRange; x <= scanRange; x += scanStep) {
      if (field.isStable(x, y)) stableRegionCount++;
    }
  }
  const totalPoints = Math.pow((2 * scanRange / scanStep) + 1, 2);
  const stableRatio = stableRegionCount / totalPoints;
  
  logTestResult(
    '中心附近存在稳定区域',
    stableRatio > 0.001,
    `中心±${scanRange*1000}mm范围内稳定区域占比: ${(stableRatio * 100).toFixed(3)}%`
  );
  
} catch (e) {
  logTestResult('对称阵列中心稳定声阱验证', false, `测试异常: ${e.message}`);
}

console.log('');
console.log('📋 测试 2: 惠更斯叠加原理验证 - 相位调节');
console.log('-'.repeat(50));

try {
  const transducers = createTransducerArray(2, 2, WAVELENGTH * 0.5);
  
  const field1 = new AcousticField([...transducers.map(t => new Transducer(t.x, t.y, t.amplitude, t.phase))]);
  
  transducers.forEach((t, i) => {
    if (i < 2) t.setPhase(Math.PI);
  });
  const field2 = new AcousticField(transducers);
  
  let maxPressure1 = 0;
  let maxPressure2 = 0;
  let maxPos1 = { x: 0, y: 0 };
  let maxPos2 = { x: 0, y: 0 };
  
  for (let y = -0.02; y <= 0.02; y += 0.0005) {
    for (let x = -0.02; x <= 0.02; x += 0.0005) {
      const p1 = field1.calculatePressure(x, y);
      const p2 = field2.calculatePressure(x, y);
      if (p1 > maxPressure1) {
        maxPressure1 = p1;
        maxPos1 = { x, y };
      }
      if (p2 > maxPressure2) {
        maxPressure2 = p2;
        maxPos2 = { x, y };
      }
    }
  }
  
  const positionShift = Math.sqrt(
    Math.pow(maxPos2.x - maxPos1.x, 2) + 
    Math.pow(maxPos2.y - maxPos1.y, 2)
  );
  
  logTestResult(
    '相位变化导致声阱位置移动',
    positionShift > 0.00001,
    `声阱位置移动距离: ${(positionShift * 1000).toFixed(4)} mm`
  );
  
  const individualPhasedTransducers = createTransducerArray(4, 4);
  const linearPhaseGradients = [];
  
  for (let phaseStep = 0; phaseStep < 4; phaseStep++) {
    const phaseTransducers = individualPhasedTransducers.map((t, i) => {
      const col = i % 4;
      return new Transducer(t.x, t.y, t.amplitude, col * phaseStep * 0.5);
    });
    const gradientField = new AcousticField(phaseTransducers);
    let maxP = 0, maxX = 0;
    for (let x = -0.02; x <= 0.02; x += 0.0005) {
      const p = gradientField.calculatePressure(x, 0);
      if (p > maxP) { maxP = p; maxX = x; }
    }
    linearPhaseGradients.push(maxX);
  }
  
  let isMonotonic = true;
  for (let i = 1; i < linearPhaseGradients.length; i++) {
    if (linearPhaseGradients[i] < linearPhaseGradients[i-1]) {
      isMonotonic = false;
      break;
    }
  }
  
  logTestResult(
    '线性相位梯度导致声阱单向移动',
    isMonotonic,
    `声阱位置序列: ${linearPhaseGradients.map(x => (x*1000).toFixed(1) + 'mm').join(' → ')}`
  );
  
  const t1 = new Transducer(-WAVELENGTH, 0, 1, 0);
  const t2 = new Transducer(WAVELENGTH, 0, 1, 0);
  const directField = new AcousticField([t1, t2]);
  const interferencePoints = [];
  for (let x = -WAVELENGTH*2; x <= WAVELENGTH*2; x += WAVELENGTH / 16) {
    interferencePoints.push({
      x,
      pressure: directField.calculatePressure(x, 0)
    });
  }
  
  const standingWaveNodes = [];
  for (let i = 1; i < interferencePoints.length - 1; i++) {
    if (interferencePoints[i].pressure < interferencePoints[i-1].pressure &&
        interferencePoints[i].pressure < interferencePoints[i+1].pressure) {
      standingWaveNodes.push(interferencePoints[i].x);
    }
  }
  
  const expectedSpacing = WAVELENGTH / 2;
  let spacingCorrect = standingWaveNodes.length >= 2;
  if (spacingCorrect) {
    for (let i = 1; i < Math.min(standingWaveNodes.length, 3); i++) {
      const actualSpacing = standingWaveNodes[i] - standingWaveNodes[i-1];
      if (Math.abs(actualSpacing - expectedSpacing) / expectedSpacing > 0.3) {
        spacingCorrect = false;
        break;
      }
    }
  }
  
  logTestResult(
    '双换能器干涉符合驻波间距',
    standingWaveNodes.length >= 2 && spacingCorrect,
    `检测到 ${standingWaveNodes.length} 个波节, 预期间距: ${(expectedSpacing*1000).toFixed(1)}mm`
  );
  
} catch (e) {
  logTestResult('惠更斯叠加原理验证', false, `测试异常: ${e.message}`);
}

console.log('');
console.log('📋 测试 3: 粒子轨迹平滑性测试');
console.log('-'.repeat(50));

try {
  const transducers = createTransducerArray(4, 4);
  const field = new AcousticField(transducers);
  const particle = new Particle(0, 0.002);
  
  const trajectory = [];
  const forces = [];
  
  for (let step = 0; step < 50; step++) {
    const force = {
      x: -particle.radius * particle.radius * field.calculateGradient(particle.x, particle.y).dx * field.calculatePressure(particle.x, particle.y) * 0.00001,
      y: -particle.radius * particle.radius * field.calculateGradient(particle.x, particle.y).dy * field.calculatePressure(particle.x, particle.y) * 0.00001 - PARTICLE_MASS * GRAVITY * 0.001
    };
    forces.push(force);
    trajectory.push({ x: particle.x, y: particle.y });
    particle.update(force, 0.001);
  }
  
  let jumpCount = 0;
  const jumpThreshold = 0.00001;
  
  for (let i = 1; i < trajectory.length; i++) {
    const dx = trajectory[i].x - trajectory[i-1].x;
    const dy = trajectory[i].y - trajectory[i-1].y;
    const distance = Math.sqrt(dx*dx + dy*dy);
    if (distance > jumpThreshold) {
      jumpCount++;
    }
  }
  
  const jumpRatio = jumpCount / trajectory.length;
  
  logTestResult(
    '粒子轨迹无突变检测',
    jumpRatio < 0.5,
    `轨迹突变率: ${(jumpRatio * 100).toFixed(2)}%, 突变阈值: ${jumpThreshold*1000}mm/步`
  );
  
  let velocityChanges = [];
  let vx = 0, vy = 0;
  for (let i = 1; i < trajectory.length; i++) {
    const newVx = trajectory[i].x - trajectory[i-1].x;
    const newVy = trajectory[i].y - trajectory[i-1].y;
    const dvx = newVx - vx;
    const dvy = newVy - vy;
    velocityChanges.push(Math.sqrt(dvx*dvx + dvy*dvy));
    vx = newVx;
    vy = newVy;
  }
  
  const maxVelocityChange = Math.max(...velocityChanges);
  
  logTestResult(
    '速度变化连续性',
    maxVelocityChange < 0.001,
    `最大速度变化: ${(maxVelocityChange * 1000).toFixed(4)} mm/步`
  );
  
  const curvatures = [];
  for (let i = 1; i < trajectory.length - 1; i++) {
    const dx1 = trajectory[i].x - trajectory[i-1].x;
    const dy1 = trajectory[i].y - trajectory[i-1].y;
    const dx2 = trajectory[i+1].x - trajectory[i].x;
    const dy2 = trajectory[i+1].y - trajectory[i].y;
    const cross = dx1 * dy2 - dy1 * dx2;
    const mag1 = Math.sqrt(dx1*dx1 + dy1*dy1);
    const mag2 = Math.sqrt(dx2*dx2 + dy2*dy2);
    if (mag1 > 0 && mag2 > 0) {
      curvatures.push(Math.abs(cross) / (mag1 * mag2));
    }
  }
  
  const avgCurvature = curvatures.length > 0 ? curvatures.reduce((a, b) => a + b, 0) / curvatures.length : 0;
  
  logTestResult(
    '轨迹曲率平滑性',
    avgCurvature < 1.0,
    `平均曲率变化: ${avgCurvature.toFixed(4)}`
  );
  
  const totalDistance = trajectory.reduce((sum, p, i) => {
    if (i === 0) return 0;
    const dx = p.x - trajectory[i-1].x;
    const dy = p.y - trajectory[i-1].y;
    return sum + Math.sqrt(dx*dx + dy*dy);
  }, 0);
  
  const straightLine = Math.sqrt(
    Math.pow(trajectory[trajectory.length-1].x - trajectory[0].x, 2) +
    Math.pow(trajectory[trajectory.length-1].y - trajectory[0].y, 2)
  );
  const pathEfficiency = totalDistance > 0 ? straightLine / totalDistance : 1;
  
  logTestResult(
    '轨迹路径效率',
    pathEfficiency > 0.5,
    `路径效率: ${(pathEfficiency * 100).toFixed(2)}% (直线距离/实际距离)`
  );
  
} catch (e) {
  logTestResult('粒子轨迹平滑性测试', false, `测试异常: ${e.message}`);
}

console.log('');
console.log('📋 测试 4: 后端数据存储完整性测试');
console.log('-'.repeat(50));

async function runBackendTests() {
  return new Promise((resolve) => {
    const dbPath = './acoustic_game_test.db';
    
    if (fs.existsSync(dbPath)) {
      try {
        fs.unlinkSync(dbPath);
      } catch(e) {}
    }
    
    const db = new sqlite3.Database(dbPath);
    
    db.serialize(() => {
      db.run(`CREATE TABLE IF NOT EXISTS array_config (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        transducer_count INTEGER NOT NULL,
        frequency REAL NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )`);

      db.run(`CREATE TABLE IF NOT EXISTS transducer_params (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        config_id INTEGER,
        transducer_index INTEGER NOT NULL,
        amplitude REAL NOT NULL,
        phase REAL NOT NULL,
        x REAL NOT NULL,
        y REAL NOT NULL,
        FOREIGN KEY (config_id) REFERENCES array_config(id)
      )`);

      db.run(`CREATE TABLE IF NOT EXISTS game_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        player_name TEXT,
        start_time DATETIME DEFAULT CURRENT_TIMESTAMP,
        end_time DATETIME,
        success BOOLEAN DEFAULT 0,
        particle_path TEXT,
        final_score REAL
      )`);

      db.run(`CREATE TABLE IF NOT EXISTS control_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        record_id INTEGER,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
        transducer_index INTEGER,
        amplitude REAL,
        phase REAL,
        FOREIGN KEY (record_id) REFERENCES game_records(id)
      )`, () => {
        
        let testTransducers = createTransducerArray(4, 4);
        
        db.run(
          'INSERT INTO array_config (name, transducer_count, frequency) VALUES (?, ?, ?)',
          ['测试配置', 16, 40000],
          function(err) {
            const configId = this.lastID;
            
            const stmt = db.prepare(
              'INSERT INTO transducer_params (config_id, transducer_index, amplitude, phase, x, y) VALUES (?, ?, ?, ?, ?, ?)'
            );
            
            testTransducers.forEach((t, i) => {
              stmt.run([configId, i, t.amplitude, t.phase, t.x, t.y]);
            });
            
            stmt.finalize(() => {
              db.all('SELECT * FROM transducer_params WHERE config_id = ?', [configId], (err, rows) => {
                const allPresent = rows.length === 16;
                const amplitudesCorrect = rows.every(r => r.amplitude === 1.0);
                const coordinatesValid = rows.every(r => r.x !== undefined && r.y !== undefined);
                
                logTestResult(
                  '换能器参数完整存储',
                  allPresent && amplitudesCorrect && coordinatesValid,
                  `存储记录数: ${rows.length}/16, 振幅正确: ${amplitudesCorrect}, 坐标有效: ${coordinatesValid}`
                );
                
                db.run(
                  'INSERT INTO game_records (player_name, success, final_score) VALUES (?, ?, ?)',
                  ['测试玩家', 1, 95.5],
                  function(err) {
                    const recordId = this.lastID;
                    
                    const logStmt = db.prepare(
                      'INSERT INTO control_logs (record_id, transducer_index, amplitude, phase) VALUES (?, ?, ?, ?)'
                    );
                    
                    for (let i = 0; i < 5; i++) {
                      logStmt.run([recordId, i, 0.5 + i*0.1, i * 0.3]);
                    }
                    
                    logStmt.finalize(() => {
                      db.get('SELECT * FROM game_records WHERE id = ?', [recordId], (err, record) => {
                        db.all('SELECT * FROM control_logs WHERE record_id = ?', [recordId], (err, logs) => {
                          
                          logTestResult(
                            '游戏记录存储',
                            record && record.success === 1 && record.final_score === 95.5,
                            `玩家: ${record.player_name}, 得分: ${record.final_score}, 成功: ${record.success === 1}`
                          );
                          
                          logTestResult(
                            '操控日志完整记录',
                            logs.length === 5,
                            `操控日志数: ${logs.length}/5`
                          );
                          
                          const logsValid = logs.every(log => 
                            log.transducer_index !== null && 
                            log.amplitude !== null && 
                            log.phase !== null
                          );
                          
                          logTestResult(
                            '操控日志字段完整性',
                            logsValid,
                            '所有日志记录包含换能器索引、振幅和相位字段'
                          );
                          
                          const particlePath = JSON.stringify([{x:0, y:0}, {x:0.01, y:0.01}]);
                          db.run(
                            'UPDATE game_records SET particle_path = ? WHERE id = ?',
                            [particlePath, recordId],
                            () => {
                              db.get('SELECT particle_path FROM game_records WHERE id = ?', [recordId], (err, row) => {
                                const pathParsed = JSON.parse(row.particle_path);
                                
                                logTestResult(
                                  '粒子轨迹JSON序列化存储',
                                  pathParsed.length === 2 && pathParsed[0].x === 0,
                                  `轨迹点数量: ${pathParsed.length}`
                                );
                                
                                db.close(() => {
                                  setTimeout(() => {
                                    if (fs.existsSync(dbPath)) {
                                      try {
                                        fs.unlinkSync(dbPath);
                                      } catch(e) {}
                                    }
                                    resolve();
                                  }, 100);
                                });
                              });
                            }
                          );
                        });
                      });
                    });
                  }
                );
              });
            });
          }
        );
      });
    });
  });
}

(async () => {
  await runBackendTests();
  
  console.log('');
  console.log('='.repeat(70));
  console.log('📊 测试结果汇总');
  console.log('='.repeat(70));
  
  const passed = testResults.filter(r => r.passed).length;
  const total = testResults.length;
  
  console.log('');
  console.log(`总测试数: ${total}`);
  console.log(`通过测试: ${passed}`);
  console.log(`失败测试: ${total - passed}`);
  console.log(`通过率: ${((passed / total) * 100).toFixed(1)}%`);
  console.log('');
  
  console.log('📋 详细测试结果:');
  testResults.forEach((r, i) => {
    const status = r.passed ? '✅' : '❌';
    console.log(`${status} ${i + 1}. ${r.testName}`);
    if (r.message) {
      console.log(`   ${r.message}`);
    }
  });
  
  console.log('');
  console.log('='.repeat(70));
  
  if (passed === total) {
    console.log('🎉 所有测试通过！声悬浮系统功能验证完成。');
  } else {
    console.log('⚠️  部分测试未通过，请检查相关功能。');
  }
  console.log('='.repeat(70));
  
})();
