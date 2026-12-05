import {AppRegistry} from 'react-native';
import appConfig from './app.json';
import App from './android-host/app/src/App';

AppRegistry.registerComponent(appConfig.name, () => App);
