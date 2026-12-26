import {isAbsolute, sep} from "node:path"

/**
 * A file named from the cwd. The path is not normalized, so a link before ".." and a slash at the end mean what they mean to the system.
 * With no cwd, or for an absolute path, it is the path as it is.
 */
export const pathFrom = (cwd: string | undefined, file: string): string => {
    if (!cwd || isAbsolute(file)) return file
    return cwd.endsWith(sep) ? `${cwd}${file}` : `${cwd}${sep}${file}`
}
