class Game {
  constructor() {
    this.canvas = document.getElementById('gameCanvas');
    this.renderer = new Renderer(this.canvas);
    this.transducers = createTransducerArray(4, 4);
    this.useAdaptiveField = true;
    this.field = this.useAdaptiveField 
      ? new AdaptiveAcousticField(this.transducers)
      : new AcousticField(this.transducers);
    this.particle = new Particle(0, 0.02);
    this.target = { x: 0.03, y: 0.01 };
    this.selectedTransducer = 0;
    this.isRunning = false;
    this.particlePath = [];
    this.recordId = null;
    this.startTime = null;
    this.perfStats = { frames: 0, lastUpdate: 0, fps: 0 };
    
    this.setupControls();
    this.setupEventListeners();
    this.startGame();
  }

  setupControls() {
    const amplitudeSlider = document.getElementById('amplitude');
    const phaseSlider = document.getElementById('phase');
    const amplitudeValue = document.getElementById('amplitudeValue');
    const phaseValue = document.getElementById('phaseValue');
    const transducerSelect = document.getElementById('transducerSelect');
    const phaseDisplay = document.getElementById('phaseDisplayNormalized');
    
    for (let i = 0; i < this.transducers.length; i++) {
      const option = document.createElement('option');
      option.value = i;
      option.textContent = `换能器 ${i}`;
      transducerSelect.appendChild(option);
    }
    
    transducerSelect.value = this.selectedTransducer;
    
    transducerSelect.addEventListener('change', (e) => {
      this.selectedTransducer = parseInt(e.target.value);
      const t = this.transducers[this.selectedTransducer];
      amplitudeSlider.value = t.amplitude;
      phaseSlider.value = t.phase;
      amplitudeValue.textContent = t.amplitude.toFixed(2);
      this.updatePhaseDisplay(t.phase, phaseValue, phaseDisplay);
    });
    
    amplitudeSlider.addEventListener('input', (e) => {
      const value = parseFloat(e.target.value);
      this.transducers[this.selectedTransducer].setAmplitude(value);
      amplitudeValue.textContent = value.toFixed(2);
      this.logControlChange();
    });
    
    phaseSlider.addEventListener('input', (e) => {
      const rawValue = parseFloat(e.target.value);
      const normalizedPhase = this.normalizePhase(rawValue);
      
      this.transducers[this.selectedTransducer].phase = normalizedPhase;
      this.updatePhaseDisplay(rawValue, phaseValue, phaseDisplay);
      this.logControlChange();
    });
    
    phaseSlider.addEventListener('change', (e) => {
      const rawValue = parseFloat(e.target.value);
      const normalizedPhase = this.normalizePhase(rawValue);
      e.target.value = normalizedPhase;
      this.transducers[this.selectedTransducer].phase = normalizedPhase;
      this.updatePhaseDisplay(normalizedPhase, phaseValue, phaseDisplay);
    });
    
    const t = this.transducers[this.selectedTransducer];
    this.updatePhaseDisplay(t.phase, phaseValue, phaseDisplay);
  }
  
  normalizePhase(phase) {
    return ((phase % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  }
  
  phaseToDegrees(phase) {
    return ((phase * 180 / Math.PI) % 360 + 360) % 360;
  }
  
  updatePhaseDisplay(rawPhase, rawElement, normalizedElement) {
    const normalized = this.normalizePhase(rawPhase);
    const degrees = this.phaseToDegrees(normalized);
    
    if (rawElement) rawElement.textContent = rawPhase.toFixed(2);
    if (normalizedElement) {
      normalizedElement.textContent = `${normalized.toFixed(2)} rad (${degrees.toFixed(1)}°)`;
      
      if (normalized < Math.PI / 2) {
        normalizedElement.style.color = '#4ade80';
      } else if (normalized < Math.PI) {
        normalizedElement.style.color = '#60a5fa';
      } else if (normalized < Math.PI * 1.5) {
        normalizedElement.style.color = '#fbbf24';
      } else {
        normalizedElement.style.color = '#f87171';
      }
    }
  }

  setupEventListeners() {
    this.canvas.addEventListener('click', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      
      for (let i = 0; i < this.transducers.length; i++) {
        const t = this.transducers[i];
        const tx = this.renderer.toScreenX(t.x);
        const ty = this.renderer.toScreenY(t.y);
        const dist = Math.sqrt((sx - tx) ** 2 + (sy - ty) ** 2);
        
        if (dist < 20) {
          this.selectedTransducer = i;
          document.getElementById('transducerSelect').value = i;
          const t = this.transducers[i];
          document.getElementById('amplitude').value = t.amplitude;
          document.getElementById('phase').value = t.phase;
          document.getElementById('amplitudeValue').textContent = t.amplitude.toFixed(2);
          document.getElementById('phaseValue').textContent = t.phase.toFixed(2);
          break;
        }
      }
    });
  }

  async startGame() {
    try {
      const response = await fetch('/api/games/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ player_name: '玩家' })
      });
      const data = await response.json();
      this.recordId = data.record_id;
    } catch (e) {
      console.log('无法连接到服务器，本地模式运行');
    }
    
    this.startTime = Date.now();
    this.isRunning = true;
    this.gameLoop();
  }

  async logControlChange() {
    if (!this.recordId) return;
    
    const logEntry = {
      transducer_index: this.selectedTransducer,
      amplitude: this.transducers[this.selectedTransducer].amplitude,
      phase: this.transducers[this.selectedTransducer].phase
    };
    
    this.pendingLogs = this.pendingLogs || [];
    this.pendingLogs.push(logEntry);
    
    if (this.pendingLogs.length >= 10) {
      this.flushPendingLogs();
    } else {
      clearTimeout(this.logFlushTimeout);
      this.logFlushTimeout = setTimeout(() => this.flushPendingLogs(), 500);
    }
  }

  async flushPendingLogs() {
    if (!this.recordId || !this.pendingLogs || this.pendingLogs.length === 0) return;
    
    const logsToSend = [...this.pendingLogs];
    this.pendingLogs = [];
    
    try {
      await fetch(`/api/games/${this.recordId}/log/batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ logs: logsToSend })
      });
    } catch (e) {
      this.pendingLogs = [...logsToSend, ...this.pendingLogs].slice(-100);
    }
  }

  async endGame(success) {
    this.isRunning = false;
    const score = this.calculateScore();
    
    await this.flushPendingLogs();
    
    if (this.recordId) {
      try {
        await fetch(`/api/games/${this.recordId}/end`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            success: success,
            particle_path: this.particlePath,
            final_score: score
          })
        });
      } catch (e) {}
    }
    
    const message = success 
      ? `恭喜！成功完成！得分: ${score.toFixed(1)}` 
      : `游戏结束！得分: ${score.toFixed(1)}`;
    alert(message);
  }

  calculateScore() {
    const dx = this.particle.x - this.target.x;
    const dy = this.particle.y - this.target.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    const timeBonus = Math.max(0, 60 - (Date.now() - this.startTime) / 1000);
    return Math.max(0, 100 - distance * 1000 + timeBonus);
  }

  checkWin() {
    const dx = this.particle.x - this.target.x;
    const dy = this.particle.y - this.target.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    return distance < 0.005;
  }

  checkBoundary() {
    const limit = 0.05;
    return Math.abs(this.particle.x) > limit || Math.abs(this.particle.y) > limit;
  }

  gameLoop() {
    if (!this.isRunning) return;
    
    this.perfStats.frames++;
    const now = Date.now();
    if (now - this.perfStats.lastUpdate > 1000) {
      this.perfStats.fps = this.perfStats.frames / (now - this.perfStats.lastUpdate) * 1000;
      this.perfStats.frames = 0;
      this.perfStats.lastUpdate = now;
    }
    
    this.checkAndRecaptureParticle();
    
    if (this.field.updateParticlePosition) {
      this.field.updateParticlePosition(this.particle.x, this.particle.y);
    }
    
    const force = this.field.calculateForce(this.particle);
    this.particle.update(force);
    
    this.particlePath.push({ x: this.particle.x, y: this.particle.y });
    if (this.particlePath.length > 500) {
      this.particlePath.shift();
    }
    
    this.render();
    this.updateStatus();
    
    if (this.checkWin()) {
      this.endGame(true);
      return;
    }
    
    if (this.checkBoundary()) {
      this.tryRecoverFromBoundary();
      return;
    }
    
    requestAnimationFrame(() => this.gameLoop());
  }

  checkAndRecaptureParticle() {
    const isStable = this.field.isStable(this.particle.x, this.particle.y);
    const speed = Math.sqrt(this.particle.vx ** 2 + this.particle.vy ** 2);
    const instabilityThreshold = 0.1;
    
    if (!isStable && speed > instabilityThreshold) {
      this.unstableFrames = (this.unstableFrames || 0) + 1;
      
      if (this.unstableFrames > 60) {
        const nearestTrap = this.field.findNearestTrap(this.particle.x, this.particle.y);
        
        if (nearestTrap.found) {
          const dx = nearestTrap.x - this.particle.x;
          const dy = nearestTrap.y - this.particle.y;
          const distance = Math.sqrt(dx * dx + dy * dy);
          
          if (distance < 0.03) {
            this.particle.vx += dx * 50;
            this.particle.vy += dy * 50;
          }
        }
        
        this.unstableFrames = 0;
      }
    } else {
      this.unstableFrames = 0;
    }
  }

  tryRecoverFromBoundary() {
    const nearestTrap = this.field.findNearestTrap(0, 0, 0.04);
    
    if (nearestTrap.found) {
      this.particle.x = nearestTrap.x;
      this.particle.y = nearestTrap.y;
    } else {
      this.particle.x = 0;
      this.particle.y = 0.01;
    }
    
    this.particle.vx = 0;
    this.particle.vy = 0;
    
    this.boundaryRecoveryCount = (this.boundaryRecoveryCount || 0) + 1;
    
    if (this.boundaryRecoveryCount >= 3) {
      this.endGame(false);
      return;
    }
    
    this.showRecoveryNotification();
    
    setTimeout(() => {
      if (this.isRunning) {
        requestAnimationFrame(() => this.gameLoop());
      }
    }, 100);
  }

  showRecoveryNotification() {
    const notification = document.createElement('div');
    notification.style.cssText = `
      position: fixed;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      background: rgba(255, 193, 7, 0.9);
      color: #000;
      padding: 15px 30px;
      border-radius: 10px;
      font-weight: bold;
      z-index: 1000;
      animation: fadeInOut 2s ease-in-out;
    `;
    notification.textContent = '⚠️ 粒子已自动复位到最近声阱';
    
    if (!document.getElementById('recovery-style')) {
      const style = document.createElement('style');
      style.id = 'recovery-style';
      style.textContent = `
        @keyframes fadeInOut {
          0% { opacity: 0; transform: translate(-50%, -50%) scale(0.8); }
          20% { opacity: 1; transform: translate(-50%, -50%) scale(1); }
          80% { opacity: 1; transform: translate(-50%, -50%) scale(1); }
          100% { opacity: 0; transform: translate(-50%, -50%) scale(0.8); }
        }
      `;
      document.head.appendChild(style);
    }
    
    document.body.appendChild(notification);
    setTimeout(() => notification.remove(), 2000);
  }

  render() {
    this.renderer.clear();
    this.renderer.drawGrid();
    this.renderer.drawPressureField(this.field, 30);
    this.renderer.drawPath(this.particlePath);
    this.renderer.drawTransducers(this.transducers, this.selectedTransducer);
    this.renderer.drawParticle(this.particle);
    this.renderer.drawTarget(this.target);
  }

  updateStatus() {
    const isStable = this.field.isStable(this.particle.x, this.particle.y);
    const dx = this.particle.x - this.target.x;
    const dy = this.particle.y - this.target.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    
    document.getElementById('stabilityStatus').textContent = isStable ? '稳定' : '不稳定';
    document.getElementById('stabilityStatus').className = isStable ? 'status stable' : 'status unstable';
    document.getElementById('distanceStatus').textContent = (distance * 1000).toFixed(1) + ' mm';
    document.getElementById('fpsStatus').textContent = this.perfStats.fps.toFixed(1) + ' FPS';
    
    if (this.field.getStats) {
      const stats = this.field.getStats();
      document.getElementById('cacheStatus').textContent = (stats.hitRate * 100).toFixed(1) + '%';
    } else {
      document.getElementById('cacheStatus').textContent = 'N/A';
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new Game();
});
