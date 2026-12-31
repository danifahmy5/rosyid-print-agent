/**
 * Monitoring Service
 * 
 * Monitors printer status and queue health.
 * Emits updates via WebSocket.
 */

const packageVersion = require('../../package.json').version;

class MonitoringService {
  constructor(printerService, queueManager, config, logger) {
    this.printerService = printerService;
    this.queueManager = queueManager;
    this.config = config;
    this.logger = logger;
    this.pollInterval = null;
    this.io = null;
    this.isPolling = false;
    this.lastPrinterDetectAt = Date.now();
  }

  /**
   * Set Socket.IO instance for real-time updates
   */
  setSocketIO(io) {
    this.io = io;
  }

  /**
   * Start monitoring
   */
  start() {
    const intervalMs = this.config.get('monitoring.status_poll_interval_ms', 30000);

    this.pollInterval = setInterval(() => {
      this.poll();
    }, intervalMs);

    this.logger.info('Monitoring service started');
  }

  /**
   * Stop monitoring
   */
  stop() {
    if (this.pollInterval) {
      clearInterval(this.pollInterval);
      this.pollInterval = null;
    }
    this.logger.info('Monitoring service stopped');
  }

  /**
   * Poll for status updates
   */
  async poll() {
    if (this.isPolling) return;
    this.isPolling = true;

    try {
      // Only refresh printer list at a longer interval and when no print job is active
      // to avoid spawning PowerShell Get-Printer frequently and contending with Windows Spooler
      const detectIntervalMs = this.config.get('monitoring.printer_detect_interval_ms', 600000);
      const now = Date.now();
      if (now - this.lastPrinterDetectAt >= detectIntervalMs && !this.queueManager.processing) {
        this.lastPrinterDetectAt = now;
        await this.printerService.detectPrinters();
      }

      // Emit status only if there are connected WebSocket clients
      if (this.io && this.io.engine && this.io.engine.clientsCount > 0) {
        const status = this.getFullStatus();
        this.io.emit('status', status);
      }

    } catch (error) {
      this.logger.error('Monitoring poll failed', { error: error.message });
    } finally {
      this.isPolling = false;
    }
  }

  /**
   * Get full status for dashboard
   */
  getFullStatus() {
    return {
      timestamp: new Date().toISOString(),
      printers: this.printerService.getStatusSummary(),
      queue: this.queueManager.getStats(),
      agent: this.getAgentStatus()
    };
  }

  /**
   * Get agent health status
   */
  getAgentStatus() {
    const services = this.queueManager.database.getDb() ? 'ok' : 'error';
    
    return {
      version: packageVersion,
      uptime: process.uptime(),
      memory: process.memoryUsage(),
      services: {
        database: services,
        queue: 'ok',
        printer: 'ok'
      }
    };
  }
}

module.exports = { MonitoringService };
