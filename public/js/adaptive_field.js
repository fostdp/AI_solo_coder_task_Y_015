const SPEED_OF_SOUND = 343;
const FREQUENCY = 40000;
const WAVELENGTH = SPEED_OF_SOUND / FREQUENCY;
const WAVE_NUMBER = 2 * Math.PI / WAVELENGTH;

class SpatialHash {
  constructor(cellSize = 0.002) {
    this.cellSize = cellSize;
    this.grid = new Map();
    this.hitCount = 0;
    this.missCount = 0;
  }

  getKey(x, y) {
    const cx = Math.floor(x / this.cellSize);
    const cy = Math.floor(y / this.cellSize);
    return `${cx},${cy}`;
  }

  get(x, y) {
    const key = this.getKey(x, y);
    const value = this.grid.get(key);
    if (value !== undefined) {
      this.hitCount++;
    } else {
      this.missCount++;
    }
    return value;
  }

  set(x, y, value) {
    const key = this.getKey(x, y);
    this.grid.set(key, value);
  }

  clear() {
    this.grid.clear();
  }

  getHitRate() {
    const total = this.hitCount + this.missCount;
    return total > 0 ? this.hitCount / total : 0;
  }

  prune(keepRadius, centerX, centerY) {
    const maxDist = keepRadius * keepRadius;
    let pruned = 0;
    for (const [key] of this.grid) {
      const [cx, cy] = key.split(',').map(Number);
      const x = cx * this.cellSize;
      const y = cy * this.cellSize;
      const dist = (x - centerX) ** 2 + (y - centerY) ** 2;
      if (dist > maxDist) {
        this.grid.delete(key);
        pruned++;
      }
    }
    return pruned;
  }
}

class LODLevel {
  constructor(name, resolution, maxDistance) {
    this.name = name;
    this.resolution = resolution;
    this.maxDistance = maxDistance;
    this.hash = new SpatialHash(resolution);
  }
}

class AdaptiveAcousticField {
  constructor(transducers) {
    this.transducers = transducers;
    this.lastParticleX = 0;
    this.lastParticleY = 0;
    this.frameCount = 0;
    this.totalComputeTime = 0;
    
    this.lodLevels = [
      new LODLevel('FINE', 0.0005, 0.01),
      new LODLevel('MEDIUM', 0.002, 0.03),
      new LODLevel('COARSE', 0.008, 0.1)
    ];
    
    this.forceLOD = new LODLevel('FORCE', 0.0001, 0.02);
  }

  getLODForPoint(x, y, particleX, particleY) {
    const dist = Math.sqrt((x - particleX) ** 2 + (y - particleY) ** 2);
    
    for (let i = 0; i < this.lodLevels.length; i++) {
      if (dist <= this.lodLevels[i].maxDistance) {
        return this.lodLevels[i];
      }
    }
    return this.lodLevels[this.lodLevels.length - 1];
  }

  calculatePressureAt(x, y, particleX, particleY, useCache = true) {
    const lod = this.getLODForPoint(x, y, particleX, particleY);
    
    if (useCache) {
      const cached = lod.hash.get(x, y);
      if (cached !== undefined) {
        return cached;
      }
    }
    
    const pressure = this.computeExactPressure(x, y);
    lod.hash.set(x, y, pressure);
    return pressure;
  }

  computeExactPressure(x, y) {
    let real = 0;
    let imag = 0;
    
    for (const t of this.transducers) {
      const dx = x - t.x;
      const dy = y - t.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      
      if (distance < 0.0001) continue;
      
      const phase = WAVE_NUMBER * distance + t.phase;
      const amplitude = t.amplitude / distance;
      
      real += amplitude * Math.cos(phase);
      imag += amplitude * Math.sin(phase);
    }
    
    return Math.sqrt(real * real + imag * imag);
  }

  interpolateBilinear(x, y, lod, particleX, particleY) {
    const cellSize = lod.resolution;
    const baseX = Math.floor(x / cellSize) * cellSize;
    const baseY = Math.floor(y / cellSize) * cellSize;
    
    const fx = (x - baseX) / cellSize;
    const fy = (y - baseY) / cellSize;
    
    const p00 = this.calculatePressureAt(baseX, baseY, particleX, particleY);
    const p10 = this.calculatePressureAt(baseX + cellSize, baseY, particleX, particleY);
    const p01 = this.calculatePressureAt(baseX, baseY + cellSize, particleX, particleY);
    const p11 = this.calculatePressureAt(baseX + cellSize, baseY + cellSize, particleX, particleY);
    
    const px0 = p00 * (1 - fx) + p10 * fx;
    const px1 = p01 * (1 - fx) + p11 * fx;
    
    return px0 * (1 - fy) + px1 * fy;
  }

  calculatePressure(x, y, forceExact = false) {
    const startTime = performance.now();
    
    if (forceExact) {
      return this.computeExactPressure(x, y);
    }
    
    const result = this.interpolateBilinear(x, y, this.forceLOD, this.lastParticleX, this.lastParticleY);
    
    this.totalComputeTime += performance.now() - startTime;
    this.frameCount++;
    
    return result;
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

  calculateForce(particle) {
    this.lastParticleX = particle.x;
    this.lastParticleY = particle.y;
    
    const grad = this.calculateGradient(particle.x, particle.y);
    const pressure = this.calculatePressure(particle.x, particle.y);
    
    const forceX = -particle.radius * particle.radius * grad.dx * pressure;
    const forceY = -particle.radius * particle.radius * grad.dy * pressure - PARTICLE_MASS * GRAVITY;
    
    return { x: forceX, y: forceY };
  }

  isStable(x, y, threshold = 0.5) {
    const pressure = this.calculatePressure(x, y, true);
    const grad = this.calculateGradient(x, y);
    const gradMag = Math.sqrt(grad.dx * grad.dx + grad.dy * grad.dy);
    
    return pressure > threshold && gradMag < 50;
  }

  updateParticlePosition(px, py) {
    this.lastParticleX = px;
    this.lastParticleY = py;
    
    if (this.frameCount % 60 === 0) {
      this.lodLevels.forEach(lod => {
        lod.hash.prune(lod.maxDistance * 2, px, py);
      });
    }
  }

  findNearestTrap(px, py, radius = 0.02, step = 0.002) {
    let maxPressure = 0;
    let bestX = px;
    let bestY = py;
    
    for (let dy = -radius; dy <= radius; dy += step) {
      for (let dx = -radius; dx <= radius; dx += step) {
        const x = px + dx;
        const y = py + dy;
        const pressure = this.calculatePressure(x, y, true);
        const stable = this.isStable(x, y);
        
        if (stable && pressure > maxPressure) {
          maxPressure = pressure;
          bestX = x;
          bestY = y;
        }
      }
    }
    
    return { x: bestX, y: bestY, found: maxPressure > 0 };
  }

  getStats() {
    const totalHits = this.lodLevels.reduce((sum, lod) => sum + lod.hash.hitCount, 0);
    const totalMisses = this.lodLevels.reduce((sum, lod) => sum + lod.hash.missCount, 0);
    const hitRate = totalHits + totalMisses > 0 ? totalHits / (totalHits + totalMisses) : 0;
    const avgTime = this.frameCount > 0 ? this.totalComputeTime / this.frameCount : 0;
    
    return {
      hitRate,
      avgComputeTimeMs: avgTime,
      frameCount: this.frameCount,
      cacheSizes: this.lodLevels.map(lod => ({
        name: lod.name,
        size: lod.hash.grid.size
      }))
    };
  }

  clearCache() {
    this.lodLevels.forEach(lod => lod.hash.clear());
    this.forceLOD.hash.clear();
  }

  renderPressureField(canvasCtx, width, height, scale, centerX, centerY) {
    const imageData = canvasCtx.createImageData(width, height);
    const data = imageData.data;
    
    const step = 4;
    
    for (let py = 0; py < height; py += step) {
      for (let px = 0; px < width; px += step) {
        const wx = (px - centerX) / scale;
        const wy = (py - centerY) / scale;
        
        const lod = this.getLODForPoint(wx, wy, this.lastParticleX, this.lastParticleY);
        const pressure = this.calculatePressureAt(wx, wy, this.lastParticleX, this.lastParticleY);
        const isStable = this.isStable(wx, wy);
        
        const normalized = Math.min(pressure / 2, 1);
        let r, g, b;
        
        if (isStable) {
          r = Math.floor(50 + normalized * 100);
          g = Math.floor(150 + normalized * 100);
          b = 255;
        } else {
          r = Math.floor(255 * normalized);
          g = Math.floor(100 * normalized);
          b = Math.floor(50 * normalized);
        }
        
        if (lod.name === 'FINE') {
          g += 30;
        } else if (lod.name === 'COARSE') {
          r += 30;
        }
        
        for (let dy = 0; dy < step && py + dy < height; dy++) {
          for (let dx = 0; dx < step && px + dx < width; dx++) {
            const idx = ((py + dy) * width + (px + dx)) * 4;
            data[idx] = Math.min(255, r);
            data[idx + 1] = Math.min(255, g);
            data[idx + 2] = Math.min(255, b);
            data[idx + 3] = 200;
          }
        }
      }
    }
    
    canvasCtx.putImageData(imageData, 0, 0);
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { AdaptiveAcousticField, SpatialHash, LODLevel };
}
