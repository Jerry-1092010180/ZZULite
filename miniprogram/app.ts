import { ready } from './services/auth';
import { energyCollector } from './services/energy-collector';
App<IAppOption>({ globalData: {}, onLaunch() { ready(); }, onShow() { void energyCollector.start(); }, onHide() { energyCollector.stop(); } });
