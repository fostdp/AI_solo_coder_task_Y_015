const SPEED_OF_SOUND = 343;
const FREQUENCY = 40000;
const WAVELENGTH = SPEED_OF_SOUND / FREQUENCY;
const WAVE_NUMBER = 2 * Math.PI / WAVELENGTH;
const PARTICLE_MASS = 0.001;
const GRAVITY = 9.8;
const DAMPING = 0.95;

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
      
      if (distance < 0.001) continue;
      
      const phase = WAVE_NUMBER * distance + t.phase;
      const amplitude = t.amplitude / distance;
      
      real += amplitude * Math.cos(phase);
      imag += amplitude * Math.sin(phase);
    }
    
    return Math.sqrt(real * real + imag * imag);
  }

  calculateGradient(x, y, h = 0.001) {
    const pCenter = this.calculatePressure(x, y);
    const pX = this.calculatePressure(x + h, y);
    const pY = this.calculatePressure(x, y + h);
    
    return {
      dx: (pX - pCenter) / h,
      dy: (pY - pCenter) / h
    };
  }

  calculateForce(particle) {
    const grad = this.calculateGradient(particle.x, particle.y);
    const pressure = this.calculatePressure(particle.x, particle.y);
    
    const forceX = -particle.radius * particle.radius * grad.dx * pressure;
    const forceY = -particle.radius * particle.radius * grad.dy * pressure - PARTICLE_MASS * GRAVITY;
    
    return { x: forceX, y: forceY };
  }

  isStable(x, y, threshold = 0.5) {
    const pressure = this.calculatePressure(x, y);
    const grad = this.calculateGradient(x, y);
    const gradMag = Math.sqrt(grad.dx * grad.dx + grad.dy * grad.dy);
    
    return pressure > threshold && gradMag < 50;
  }

  findNearestTrap(particleX, particleY, searchRadius = 0.02, step = 0.002) {
    let nearestX = particleX;
    let nearestY = particleY;
    let maxPressure = 0;
    let foundTrap = false;
    
    for (let dy = -searchRadius; dy <= searchRadius; dy += step) {
      for (let dx = -searchRadius; dx <= searchRadius; dx += step) {
        const x = particleX + dx;
        const y = particleY + dy;
        const pressure = this.calculatePressure(x, y);
        const isStable = this.isStable(x, y);
        
        if (isStable && pressure > maxPressure) {
          maxPressure = pressure;
          nearestX = x;
          nearestY = y;
          foundTrap = true;
        }
      }
    }
    
    if (!foundTrap) {
      nearestX = 0;
      nearestY = 0;
    }
    
    return { x: nearestX, y: nearestY, found: foundTrap };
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
    this.phase = ((phase % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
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
