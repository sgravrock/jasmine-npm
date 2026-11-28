class WatchWorker {
  #loader;
  #clusterWorker;

  constructor(options = {}) {
    this.#clusterWorker = options.clusterWorker;

    this.#clusterWorker.on('message', msg => {
      switch (msg.type) {
        // case 'configure':
        //   this.configure(msg.configuration);
        //   break;

        default:
          console.error('Jasmine worker got an unrecognized message:', msg);
      }
    });

    this.#clusterWorker.send({type: 'readyForConfig'});
  }
}

module.exports = WatchWorker;
