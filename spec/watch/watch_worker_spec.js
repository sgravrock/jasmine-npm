const EventEmitter = require('node:events');
const WatchWorker = require('../../lib/watch/watch_worker');
const ParallelWorker = require("../../lib/parallel_worker");

fdescribe('WatchWorker', function() {
  beforeEach(function() {
    this.clusterWorker = new EventEmitter();
    this.clusterWorker.send = jasmine.createSpy('clusterWorker.send');
    this.clusterWorker.isConnected = jasmine.createSpy(
      'clusterWorker.isConnected'
    ).and.returnValue(true);
  });

  it('emits readyForConfig upon construction', function() {
    new WatchWorker({clusterWorker: this.clusterWorker});
    expect(this.clusterWorker.send).toHaveBeenCalledWith({
      type: 'readyForConfig'
    });
  });

  describe('When a configure message is received', function() {
    // it('installs globals if globals is undefined', async function () {
    // it('does not install globals if globals is false', async function() {
    // it('boots jasmine-core normally if globals is true', async function() {

    // it('sends a fatalError message when the core module fails to load', async function() {

    // it('creates and configures an env', async function() {
    // it('supports custom loaders', async function() {
    // it('applies a spec filter if specified', async function() {
    // it('loads helper files', async function() {
    // it('loads requires before helpers', async function() {
  });

});
