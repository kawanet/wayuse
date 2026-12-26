import {EN, HTML} from "html-ele"
import type {WayuseClient} from "wayuse"
import {$, BASE} from "./console-client.ts"
import {type Item, menuItems} from "./menu-items.ts"

const icon = (name: string) => EN`<svg aria-hidden="true"><use href="${BASE}console/images/icons.svg#${name}"/></svg>`

const link = ({title, icon: mark, id, path, target}: Item, home: boolean) => {
    const href = BASE + "console/" + path
    const current = location.pathname === href
    return EN`
        <a href="${href}" ${!current && target && EN`target="${target}"`} ${current && EN`aria-current="page"`}>
            ${icon(mark)}
            <span>${title}${home && id && id !== title && EN`<small>${id}</small>`}</span>
            ${icon(current ? "check" : target ? "ext" : "next")}
        </a>`
}

export const showMenu = (config: WayuseClient.Config, slots: WayuseClient.Slot[]): void => {
    const home = !!$("home")
    const groups = menuItems(config, slots, BASE)
    $("groups").replaceChildren(HTML`
        ${groups.map(({name, items}) => EN`
            <section class="group" data-group="${name}">
                <h2>${name} ${home && EN`<small>${items.length}</small>`}</h2>
                ${items.map(item => link(item, home))}
            </section>`)}
    `)
    $("groups").querySelector("a[aria-current]")?.addEventListener("click", event => {
        event.preventDefault()
        $("menu").hidePopover()
    })
}

// Share the requests with the page, which may need to report a failed screen list.
export const loadMenu = (client: WayuseClient.Client) => {
    const config = client.getConfig()
    const slots = client.getSlots()
    Promise.all([config, slots.catch(() => [])]).then(([settings, screens]) => showMenu(settings, screens), error => console.warn(error))
    return {config, slots}
}
