/** What runs the image, which decides the files a build writes beside the Dockerfile. */
export type Runner = "compose" | "sh" | "devcontainer"

export interface BuildOptions {
    /** The values of console.vars, with the defaults among them. Default: the defaults alone. */
    vars?: Record<string, string>
    /** Whether the console's scripts and the packages beside them are made small. Default: true. */
    terser?: boolean
    /** The directory of the configuration, as Docker Compose names its project after it. The scripts name the image and the volume the same way. Default: "wayuse". */
    project?: string
    /** The path from the output directory to the directory of the configuration, for the paths of docker.volumes and docker.mounts. Default: the same directory. */
    projectDir?: string
    /** The path from the folder that an editor opens to the directory of the configuration, for a dev container. Default: the same directory. */
    workspaceDir?: string
    /** output.runner of the configuration, as runnerOf checks it. Default: "compose". */
    runner?: Runner
    /** docker of the configuration, as dockerOf checks it. Default: the port published on this host alone. */
    docker?: DockerOptions
    /** devcontainer of the configuration, as devcontainerOptionsOf checks it. Default: none. */
    devcontainer?: Record<string, unknown>
}

/** How Docker builds the image and runs it. */
export interface DockerOptions {
    /** The image to build on in place of the default. */
    from?: string
    /** The variables of the container, beside those that every image has. */
    env?: Record<string, string | true>
    /** The ports the host publishes, each as `docker run -p` takes it. */
    ports: string[]
    /** The host name in the container. */
    hostname?: string
    /** "host" for the host name of the host. */
    uts?: "host"
    /** The size of /dev/shm in place of the one for the screens. */
    shmSize?: string
    /** The name of the home volume to share across projects. */
    homeVolume?: string
    /** Where the container has the directory of the configuration, and starts. Default: not there, and it starts in the home. */
    workspaceFolder?: string
    /** Binds of the host, each as `docker run -v` takes it. */
    volumes?: string[]
    /** Binds of the host, each as `docker run --mount` takes it. */
    mounts?: string[]
}
