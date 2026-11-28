const cluster = require('node:cluster');
const {EventEmitter} = require('node:events');


// Reusable wrapper around Node's cluster lib, for implementing worker processes
// that use Jasmine configuration.

class JasmineCluster {
  #cluster;

  constructor(options = {}) {
    this.#cluster = options.cluster || cluster;
    this.workers = [];
  }

  setupPrimary(options) {
    this.#cluster.setupPrimary(options);
  }

  disconnect() {
    return new Promise(resolve => this.#cluster.disconnect(resolve));
  }

  fork() {
    const w = new JasmineWorker(this.#cluster.fork());
    this.workers.push(w);

    w.on('exit', () => {
      this.workers = this.workers.filter(el => el !== w);
    });

    return w;
  }
}

class JasmineWorker extends EventEmitter {
  #worker;
  #done;

  constructor(underlyingWorker) {
    super();
    this.#worker = underlyingWorker;
    this.#done = false;

    this.#worker.on('exit', () => {
      if (!this.#done) {
        this.emit('unexpectedExit');
      }

      this.emit('exit');
    });
  }

  configure(configuration) {
    return new Promise((resolve) => {
      let booted = false;
      this.#worker.on('message', msg => {
        console.log('message in JasmineWorker#configure:', msg)
        switch (msg.type) {
          // If custom ES module loaders are in use, there is a delay between
          // when the fork() call above returns and when the worker is
          // actually able to receive messages. To prevent the configure
          // message from being lost, don't send it until the worker asks for
          // it.
          case 'readyForConfig':
            this.#worker.send({type: 'configure', configuration});
            break;

          // Wait for the worker to acknowledge that it's booted so that we don't
          // tell it to run specs while it's booting.
          case 'booted':
            booted = true;
            resolve();
            break;

          case 'fatalError':
            const formatted = formatErrorFromWorker(msg.error, msg.error.message);
            this.emit('fatalError', new Error(formatted));
            break;

          default:
            if (!booted) {
              console.error('Got unexpected message from Jasmine worker during boot:',
                  msg);
            }
            break;
        }
      });
    });
  }

  send(msg) {
    this.#worker.send(msg);
  }

  onMessage(handler) {
    this.#worker.on('message', handler);
  }

  markDone() {
    this.#done = true;
  }

  disconnect() {
    this.#done = true;
    this.#worker.disconnect();
  }
}

function formatErrorFromWorker(error) {
  // error isn't an Error instance (those don't survive IPC) so we have
  // to do some extra work to make it display nicely.
  const lines = ['Fatal error in worker: '+ error.message];
  const stack = error.stack.split('\n');
  let i = 0;

  if (stack[0].indexOf(error.message) !== 0) {
    i = 1;
  }

  for (; i < stack.length; i++) {
    lines.push(stack[i]);
  }

  return lines.join('\n');
}

module.exports = { JasmineCluster, JasmineWorker };
