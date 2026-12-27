/**
 * Add a few system links to the settings sidebar menu for easier access and better visibility by users.
 */
import { Translation } from './utils/strings';

export const RenderSettings = {
    /**
     * Insert the system links below the system's row, in the sidebar and in a popped out settings tab.
     */
    listen: () => {
        Hooks.on("renderSettings", (_app, html: HTMLElement) => {
            const systemRow = html.querySelector<HTMLElement>('.info .system');
            if (!systemRow || html.querySelector('.system-links')) return;

            const systemInfo = systemRow.cloneNode(false) as HTMLElement;
            systemInfo.classList.remove('system');
            systemInfo.classList.add('system-links');

            const links = [
                {
                    url: "https://github.com/SR5-FoundryVTT/SR5-FoundryVTT/releases/latest/",
                    label: "SR5.Labels.Sidebar.Changelog",
                },
                {
                    url: "https://github.com/SR5-FoundryVTT/SR5-FoundryVTT/issues/",
                    label: "SR5.Labels.Sidebar.Issues",
                },
                {
                    url: "http://sr5-foundryvtt.privateworks.com/index.php/Main_Page",
                    label: "SR5.Labels.Sidebar.Wiki",
                },
            ] satisfies { url: string; label: Translation }[];
            const anchorLinks = links.map((data): HTMLAnchorElement => {
                const anchor = document.createElement('a');
                anchor.href = data.url;
                anchor.innerText = game.i18n.localize(data.label);
                anchor.target = "_blank";
                return anchor;
            });
            systemInfo.append(...anchorLinks);
            systemRow.after(systemInfo);
        });
    }
}