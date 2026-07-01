import { AnimatedFlowMap } from "../../src/visual";
import powerbiVisualsApi from "powerbi-visuals-api";
import IVisualPlugin = powerbiVisualsApi.visuals.plugins.IVisualPlugin;
import VisualConstructorOptions = powerbiVisualsApi.extensibility.visual.VisualConstructorOptions;
import DialogConstructorOptions = powerbiVisualsApi.extensibility.visual.DialogConstructorOptions;
var powerbiKey: any = "powerbi";
var powerbi: any = window[powerbiKey];
var animatedFlowMapV2_1782802869071: IVisualPlugin = {
    name: 'animatedFlowMapV2_1782802869071',
    displayName: 'Animated Flow Map V2',
    class: 'AnimatedFlowMap',
    apiVersion: '5.3.0',
    create: (options?: VisualConstructorOptions) => {
        if (AnimatedFlowMap) {
            return new AnimatedFlowMap(options);
        }
        throw 'Visual instance not found';
    },
    createModalDialog: (dialogId: string, options: DialogConstructorOptions, initialState: object) => {
        const dialogRegistry = (<any>globalThis).dialogRegistry;
        if (dialogId in dialogRegistry) {
            new dialogRegistry[dialogId](options, initialState);
        }
    },
    custom: true
};
if (typeof powerbi !== "undefined") {
    powerbi.visuals = powerbi.visuals || {};
    powerbi.visuals.plugins = powerbi.visuals.plugins || {};
    powerbi.visuals.plugins["animatedFlowMapV2_1782802869071"] = animatedFlowMapV2_1782802869071;
}
export default animatedFlowMapV2_1782802869071;