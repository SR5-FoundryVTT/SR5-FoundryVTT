'use strict';
const fs = require('fs-extra');
const path = require('path');
const { finished } = require('stream/promises');
const { setTimeout: wait } = require('timers/promises');

// Sass
const gulpsass = require('gulp-sass')(require('sass'));

// Gulp
const gulp = require('gulp');
const cp = require('child_process');
const esbuild = require('esbuild');

// Config
const distName = 'dist';
const destFolder = path.resolve(process.cwd(), distName);
const jsBundle = 'bundle.js';
const entryPoint = path.resolve(process.cwd(), 'src/module/main.ts');
const typescriptPackagePath = require.resolve('typescript/package.json');
const tscScriptPath = path.join(path.dirname(typescriptPackagePath), 'bin', 'tsc');

/**
 * CLEAN
 * Removes all files from the dist folder
 */
async function cleanDist() {
    if (await fs.pathExists(destFolder))
        await fs.emptyDir(destFolder);
}

/**
 * JS BUILD
 * @param {string} env - 'prod' or 'dev' to set the environment variable for the build
 */
async function buildJS(env) {
    await esbuild.build({
        entryPoints: [entryPoint],
        bundle: true,
        keepNames: true, // esbuild doesn't guarantee names of classes, so we need to inject .name with the original cls name
        minify: false, // BEWARE: minify: true will break the system as class names are used as string references
        sourcemap: true,
        format: 'esm',
        outfile: path.resolve(destFolder, jsBundle),
        define: {
            'process.env.ENV': JSON.stringify(env),
        },
        plugins: [],
    });
}

function startTypeCheckWatch() {
    const tscArgs = ['-p', 'tsconfig.json', '--noEmit', '--watch', '--preserveWatchOutput'];
    const tsc = cp.spawn(process.execPath, [tscScriptPath, ...tscArgs], {
        stdio: 'inherit',
        windowsHide: true,
    });

    const stopTsc = () => {
        try {
            if (process.platform === 'win32')
                cp.execFileSync('taskkill', ['/pid', String(tsc.pid), '/t', '/f'], { stdio: 'ignore' });
            else
                tsc.kill('SIGTERM');
        } catch (_err) { /* Ignore errors when killing the process, as it might have already exited */ }
    };

    process.once('exit', stopTsc);
    process.once('SIGINT', () => { stopTsc(); process.exit(130); });
    process.once('SIGTERM', () => { stopTsc(); process.exit(143); });

    tsc.on('error', (err) => {
        console.error('Error running tsc watch:', err);
    });

    tsc.on('exit', (code) => {
        if (code) console.error(`tsc watch exited with code ${code}`);
    });
}

const buildJSProd = () => buildJS('prod');
const buildJSDev = () => buildJS('dev');

/**
 * COPY ASSETS
 */
async function copyAssets() {
    await Promise.all([
        finished(gulp.src('public/**/*', {encoding: false}).pipe(gulp.dest(destFolder))),
        finished(gulp.src('src/templates/**/*').pipe(gulp.dest(path.resolve(destFolder, 'templates')))),
        finished(gulp.src('src/module/tours/jsons/**/*').pipe(gulp.dest(path.resolve(destFolder, 'tours')))),
    ]);
}

/**
 * WATCH
 * @param {string} env - 'prod' or 'dev' to set the environment variable for the build
 */
async function watch(env) {
    // Absolute folders only: chokidar doesn't throttle globs and never releases deleted relative folders.
    function watchCopy(sourceRoot, outputRoot) {
        const watcher = gulp.watch(path.resolve(sourceRoot));
        const changedAgain = new Map();

        const mirror = async (sourcePath, delay = 100) => {
            // Let the change finish: chokidar doesn't report further ones within 50 ms.
            await wait(delay);
            try {
                const relativePath = path.relative(path.resolve(sourceRoot), path.resolve(sourcePath));
                if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
                    throw new Error(`Refusing to mirror watched path outside ${sourceRoot}: ${sourcePath}`);
                }
                const targetPath = path.resolve(destFolder, outputRoot, relativePath);
                if (await fs.pathExists(sourcePath)) {
                    await fs.ensureDir(path.dirname(targetPath));
                    // fs.copy deletes the old copy first and loses it when the source can't be read.
                    await fs.copyFile(sourcePath, targetPath);
                } else {
                    await fs.remove(targetPath);
                }
            } catch (error) {
                // Another program may be using the file.
                if (delay < 1000) await mirror(sourcePath, delay * 2);
                else console.error(error);
            }
        };

        // Git deletes and rewrites the files it changes, so chokidar can report an 'unlink' for a file that is back already.
        // Every event therefore mirrors the current state of the file, and never twice at the same time.
        const sync = async (sourcePath) => {
            if (changedAgain.has(sourcePath)) {
                changedAgain.set(sourcePath, true);
                return;
            }

            do {
                changedAgain.set(sourcePath, false);
                await mirror(sourcePath);
            } while (changedAgain.get(sourcePath));
            changedAgain.delete(sourcePath);
        };

        watcher.on('add', sync);
        watcher.on('change', sync);
        watcher.on('unlink', sync);
        return watcher;
    }

    watchCopy('public', '');
    watchCopy('src/templates', 'templates');
    watchCopy('src/module/tours/jsons', 'tours');

    const sassWatcher = gulp.watch(path.resolve('src/css'));
    const rebuildSass = () => buildSass().catch((error) => console.error(error));
    sassWatcher.on('add', rebuildSass);
    sassWatcher.on('change', rebuildSass);
    sassWatcher.on('unlink', rebuildSass);

    const context = await esbuild.context({
        entryPoints: [entryPoint],
        bundle: true,
        keepNames: true, // esbuild doesn't guarantee names of classes, so we need to inject .name with the original cls name
        minify: false, // BEWARE: minify: true will break the system as class names are used as string references
        sourcemap: true,
        format: 'esm',
        outfile: path.resolve(destFolder, jsBundle),
        define: {
            'process.env.ENV': JSON.stringify(env),
        },
        plugins: [],
    });

    startTypeCheckWatch();
    await context.watch();
}

const watchProd = () => watch('prod');
const watchDev = () => watch('dev');

/**
 * SASS
 */
async function buildSass() {
    await finished(
        gulp
            .src('src/css/bundle.scss')
            .pipe(gulpsass().on('error', gulpsass.logError))
            .pipe(gulp.dest(destFolder)),
    );
}

exports.clean = cleanDist;
exports.sass = buildSass;
exports.assets = copyAssets;
exports.build = gulp.series(cleanDist, copyAssets, buildSass, buildJSProd);
exports.buildDev = gulp.series(cleanDist, copyAssets, buildSass, buildJSDev);
exports.buildProd = gulp.series(cleanDist, copyAssets, buildSass, buildJSProd);
exports.watch = gulp.series(copyAssets, buildSass, watchDev);
exports.watchProd = gulp.series(copyAssets, buildSass, watchProd);
exports.watchDev = gulp.series(copyAssets, buildSass, watchDev);
exports.rebuild = exports.build;
