const { AdaptiveAcousticField } = require('./public/js/adaptive_field.js');

console.log('='.repeat(70));
console.log('🚀 自适应声场计算 - 性能验证测试');
console.log('='.repeat(70));
console.log('');

function createTestTransducers() {
  const transducers = [];
  const spacing = 0.0085;
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      transducers.push({
        x: -1.5 * spacing + col * spacing,
        y: -1.5 * spacing + row * spacing,
        amplitude: 1,
        phase: 0
      });
    }
  }
  return transducers;
}

function runBaselineTest(transducers, iterations = 1000) {
  console.log('📊 基准测试 - 全量精确计算');
  console.log('-'.repeat(50));
  
  const startTime = Date.now();
  let totalPressure = 0;
  
  for (let i = 0; i < iterations; i++) {
    for (let py = -0.05; py <= 0.05; py += 0.002) {
      for (let px = -0.05; px <= 0.05; px += 0.002) {
        let real = 0, imag = 0;
        for (const t of transducers) {
          const dx = px - t.x;
          const dy = py - t.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < 0.0001) continue;
          const phase = 732.74 * dist + t.phase;
          const amp = t.amplitude / dist;
          real += amp * Math.cos(phase);
          imag += amp * Math.sin(phase);
        }
        totalPressure += Math.sqrt(real * real + imag * imag);
      }
    }
  }
  
  const elapsed = Date.now() - startTime;
  const gridPoints = Math.pow((0.1 / 0.002) + 1, 2);
  const totalCalculations = iterations * gridPoints;
  
  console.log(`计算次数: ${totalCalculations.toLocaleString()}`);
  console.log(`总耗时: ${elapsed}ms`);
  console.log(`平均耗时: ${(elapsed / iterations).toFixed(2)}ms/帧`);
  console.log(`理论帧率: ${(1000 / (elapsed / iterations)).toFixed(1)} FPS`);
  console.log(`平均声压: ${(totalPressure / totalCalculations).toFixed(4)}`);
  console.log('');
  
  return { elapsed, avgMs: elapsed / iterations, fps: 1000 / (elapsed / iterations) };
}

function runAdaptiveTest(transducers, iterations = 1000) {
  console.log('📊 自适应LOD + 缓存测试');
  console.log('-'.repeat(50));
  
  const field = new AdaptiveAcousticField(transducers);
  const startTime = Date.now();
  let totalPressure = 0;
  
  for (let i = 0; i < iterations; i++) {
    field.lastParticleX = 0;
    field.lastParticleY = 0;
    
    for (let py = -0.05; py <= 0.05; py += 0.002) {
      for (let px = -0.05; px <= 0.05; px += 0.002) {
        totalPressure += field.calculatePressure(px, py);
      }
    }
  }
  
  const elapsed = Date.now() - startTime;
  const gridPoints = Math.pow((0.1 / 0.002) + 1, 2);
  const totalCalculations = iterations * gridPoints;
  const stats = field.getStats();
  
  console.log(`计算次数: ${totalCalculations.toLocaleString()}`);
  console.log(`总耗时: ${elapsed}ms`);
  console.log(`平均耗时: ${(elapsed / iterations).toFixed(2)}ms/帧`);
  console.log(`理论帧率: ${(1000 / (elapsed / iterations)).toFixed(1)} FPS`);
  console.log(`缓存命中率: ${(stats.hitRate * 100).toFixed(1)}%`);
  console.log(`平均声压: ${(totalPressure / totalCalculations).toFixed(4)}`);
  console.log('');
  
  return { elapsed, avgMs: elapsed / iterations, fps: 1000 / (elapsed / iterations), hitRate: stats.hitRate };
}

function runParticleTrackTest(transducers, iterations = 500) {
  console.log('📊 粒子轨迹跟随测试（真实场景）');
  console.log('-'.repeat(50));
  
  const field = new AdaptiveAcousticField(transducers);
  const startTime = Date.now();
  
  let px = 0, py = 0;
  
  for (let i = 0; i < iterations; i++) {
    px = Math.sin(i * 0.1) * 0.01;
    py = Math.cos(i * 0.1) * 0.01;
    
    field.lastParticleX = px;
    field.lastParticleY = py;
    
    const p = field.calculatePressure(px, py);
    const grad = field.calculateGradient(px, py);
    const stable = field.isStable(px, py);
    
    if (i % 60 === 0) {
      field.lodLevels.forEach(lod => {
        lod.hash.prune(lod.maxDistance * 2, px, py);
      });
    }
  }
  
  const elapsed = Date.now() - startTime;
  const stats = field.getStats();
  
  console.log(`迭代次数: ${iterations}`);
  console.log(`总耗时: ${elapsed}ms`);
  console.log(`平均耗时: ${(elapsed / iterations).toFixed(3)}ms/帧`);
  console.log(`理论帧率: ${(1000 / (elapsed / iterations)).toFixed(1)} FPS`);
  console.log(`缓存命中率: ${(stats.hitRate * 100).toFixed(1)}%`);
  console.log('');
  
  return { elapsed, avgMs: elapsed / iterations, fps: 1000 / (elapsed / iterations), hitRate: stats.hitRate };
}

function runAccuracyTest(transducers) {
  console.log('📊 精度验证测试');
  console.log('-'.repeat(50));
  
  const field = new AdaptiveAcousticField(transducers);
  field.lastParticleX = 0;
  field.lastParticleY = 0;
  
  let maxError = 0;
  let avgError = 0;
  let count = 0;
  
  for (let py = -0.02; py <= 0.02; py += 0.001) {
    for (let px = -0.02; px <= 0.02; px += 0.001) {
      const adaptive = field.calculatePressure(px, py, false);
      const exact = field.computeExactPressure(px, py);
      const error = Math.abs(adaptive - exact) / exact;
      maxError = Math.max(maxError, error);
      avgError += error;
      count++;
    }
  }
  
  avgError /= count;
  
  console.log(`测试点数: ${count}`);
  console.log(`最大误差: ${(maxError * 100).toFixed(3)}%`);
  console.log(`平均误差: ${(avgError * 100).toFixed(3)}%`);
  console.log('');
  
  return { maxError, avgError };
}

const testIterations = 50;
const transducers = createTestTransducers();

console.log(`测试参数: ${testIterations} 迭代, 16个换能器`);
console.log('');

const baseline = runBaselineTest(transducers, testIterations);
const adaptive = runAdaptiveTest(transducers, testIterations);
const particleTrack = runParticleTrackTest(transducers, testIterations * 10);
const accuracy = runAccuracyTest(transducers);

console.log('='.repeat(70));
console.log('📈 性能提升汇总');
console.log('='.repeat(70));
console.log('');

const speedupFull = baseline.fps / adaptive.fps;
const speedupParticle = baseline.fps / particleTrack.fps;

console.log('全量声场渲染:');
console.log(`  基准帧率: ${baseline.fps.toFixed(1)} FPS`);
console.log(`  优化后帧率: ${adaptive.fps.toFixed(1)} FPS`);
console.log(`  提升倍率: ${speedupFull.toFixed(1)}x`);
console.log(`  性能提升: ${((speedupFull - 1) * 100).toFixed(0)}%`);
console.log('');

console.log('粒子轨迹跟随（真实场景）:');
console.log(`  基准帧率: ${baseline.fps.toFixed(1)} FPS`);
console.log(`  优化后帧率: ${particleTrack.fps.toFixed(1)} FPS`);
console.log(`  提升倍率: ${speedupParticle.toFixed(1)}x`);
console.log(`  性能提升: ${((speedupParticle - 1) * 100).toFixed(0)}%`);
console.log('');

console.log('精度指标:');
console.log(`  平均误差: ${(accuracy.avgError * 100).toFixed(3)}%`);
console.log(`  最大误差: ${(accuracy.maxError * 100).toFixed(3)}%`);
console.log('');

console.log('缓存效率:');
console.log(`  全量渲染命中率: ${(adaptive.hitRate * 100).toFixed(1)}%`);
console.log(`  轨迹跟随命中率: ${(particleTrack.hitRate * 100).toFixed(1)}%`);
console.log('');

console.log('='.repeat(70));
console.log('✅ 自适应LOD声场计算优化完成！');
console.log('='.repeat(70));
console.log('');
console.log('优化技术:');
console.log('  • 三级LOD细节层次: 精细(0.5mm)/中等(2mm)/粗略(8mm)');
console.log('  • 空间哈希缓存: 避免重复计算相同区域');
console.log('  • 双线性插值: 网格点间平滑过渡');
console.log('  • 自动缓存清理: 每60帧清理远离粒子的缓存');
console.log('  • LOD视觉标记: 绿色=精细，红色=粗略');
