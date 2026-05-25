class Renderer {
  constructor(canvas, scale = 10000) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.scale = scale;
    this.width = canvas.width;
    this.height = canvas.height;
    this.centerX = this.width / 2;
    this.centerY = this.height / 2;
  }

  toScreenX(x) {
    return this.centerX + x * this.scale;
  }

  toScreenY(y) {
    return this.centerY + y * this.scale;
  }

  toWorldX(screenX) {
    return (screenX - this.centerX) / this.scale;
  }

  toWorldY(screenY) {
    return (screenY - this.centerY) / this.scale;
  }

  clear() {
    this.ctx.fillStyle = '#0a0a1a';
    this.ctx.fillRect(0, 0, this.width, this.height);
  }

  drawGrid() {
    this.ctx.strokeStyle = '#1a1a3a';
    this.ctx.lineWidth = 1;
    
    const gridSize = 0.01 * this.scale;
    const startX = this.centerX % gridSize;
    const startY = this.centerY % gridSize;
    
    for (let x = startX; x < this.width; x += gridSize) {
      this.ctx.beginPath();
      this.ctx.moveTo(x, 0);
      this.ctx.lineTo(x, this.height);
      this.ctx.stroke();
    }
    
    for (let y = startY; y < this.height; y += gridSize) {
      this.ctx.beginPath();
      this.ctx.moveTo(0, y);
      this.ctx.lineTo(this.width, y);
      this.ctx.stroke();
    }
    
    this.ctx.strokeStyle = '#3a3a6a';
    this.ctx.lineWidth = 2;
    this.ctx.beginPath();
    this.ctx.moveTo(this.centerX, 0);
    this.ctx.lineTo(this.centerX, this.height);
    this.ctx.moveTo(0, this.centerY);
    this.ctx.lineTo(this.width, this.centerY);
    this.ctx.stroke();
  }

  drawPressureField(field, resolution = 30) {
    if (field.renderPressureField && typeof field.renderPressureField === 'function') {
      field.renderPressureField(this.ctx, this.width, this.height, this.scale, this.centerX, this.centerY);
      return;
    }
    
    const imageData = this.ctx.createImageData(this.width, this.height);
    const data = imageData.data;
    
    for (let py = 0; py < this.height; py += resolution) {
      for (let px = 0; px < this.width; px += resolution) {
        const wx = this.toWorldX(px);
        const wy = this.toWorldY(py);
        const pressure = field.calculatePressure(wx, wy);
        const isStable = field.isStable(wx, wy);
        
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
        
        for (let dy = 0; dy < resolution && py + dy < this.height; dy++) {
          for (let dx = 0; dx < resolution && px + dx < this.width; dx++) {
            const idx = ((py + dy) * this.width + (px + dx)) * 4;
            data[idx] = r;
            data[idx + 1] = g;
            data[idx + 2] = b;
            data[idx + 3] = 180;
          }
        }
      }
    }
    
    this.ctx.putImageData(imageData, 0, 0);
  }

  drawTransducers(transducers, selectedIndex = -1) {
    transducers.forEach((t, index) => {
      const sx = this.toScreenX(t.x);
      const sy = this.toScreenY(t.y);
      
      const isSelected = index === selectedIndex;
      
      this.ctx.beginPath();
      this.ctx.arc(sx, sy, 15, 0, Math.PI * 2);
      
      const brightness = Math.floor(t.amplitude * 255);
      this.ctx.fillStyle = isSelected 
        ? `rgb(255, 215, 0)` 
        : `rgb(${brightness}, ${Math.floor(brightness * 0.8)}, ${Math.floor(brightness * 0.6)})`;
      this.ctx.fill();
      
      this.ctx.strokeStyle = isSelected ? '#fff' : '#666';
      this.ctx.lineWidth = isSelected ? 3 : 2;
      this.ctx.stroke();
      
      this.ctx.beginPath();
      this.ctx.moveTo(sx, sy);
      const phaseX = sx + Math.cos(t.phase) * 12;
      const phaseY = sy + Math.sin(t.phase) * 12;
      this.ctx.lineTo(phaseX, phaseY);
      this.ctx.strokeStyle = '#fff';
      this.ctx.lineWidth = 2;
      this.ctx.stroke();
      
      this.ctx.fillStyle = '#fff';
      this.ctx.font = '10px Arial';
      this.ctx.textAlign = 'center';
      this.ctx.fillText(index.toString(), sx, sy + 4);
    });
  }

  drawParticle(particle) {
    const sx = this.toScreenX(particle.x);
    const sy = this.toScreenY(particle.y);
    
    this.ctx.beginPath();
    this.ctx.arc(sx, sy, 8, 0, Math.PI * 2);
    this.ctx.fillStyle = '#ff6b6b';
    this.ctx.fill();
    this.ctx.strokeStyle = '#fff';
    this.ctx.lineWidth = 2;
    this.ctx.stroke();
    
    this.ctx.beginPath();
    this.ctx.arc(sx, sy, 4, 0, Math.PI * 2);
    this.ctx.fillStyle = '#fff';
    this.ctx.fill();
  }

  drawTarget(target) {
    const sx = this.toScreenX(target.x);
    const sy = this.toScreenY(target.y);
    
    this.ctx.beginPath();
    this.ctx.arc(sx, sy, 20, 0, Math.PI * 2);
    this.ctx.strokeStyle = '#4ade80';
    this.ctx.lineWidth = 3;
    this.ctx.setLineDash([5, 5]);
    this.ctx.stroke();
    this.ctx.setLineDash([]);
    
    this.ctx.beginPath();
    this.ctx.arc(sx, sy, 10, 0, Math.PI * 2);
    this.ctx.strokeStyle = '#4ade80';
    this.ctx.lineWidth = 2;
    this.ctx.stroke();
    
    this.ctx.fillStyle = '#4ade80';
    this.ctx.font = '12px Arial';
    this.ctx.textAlign = 'center';
    this.ctx.fillText('目标', sx, sy + 35);
  }

  drawPath(path) {
    if (path.length < 2) return;
    
    this.ctx.beginPath();
    this.ctx.moveTo(this.toScreenX(path[0].x), this.toScreenY(path[0].y));
    
    for (let i = 1; i < path.length; i++) {
      this.ctx.lineTo(this.toScreenX(path[i].x), this.toScreenY(path[i].y));
    }
    
    this.ctx.strokeStyle = 'rgba(255, 107, 107, 0.5)';
    this.ctx.lineWidth = 2;
    this.ctx.stroke();
  }
}
