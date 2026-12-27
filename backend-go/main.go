package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
)

func main() {
	if err := run(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Printf("fatal: %v", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := parseRuntimeConfig(os.Args[1:], os.LookupEnv)
	if err != nil {
		if errors.Is(err, flag.ErrHelp) {
			fmt.Println("usage: eucli-studio-backend -data-dir <dir> -token <token> [-port <0|1024-65535>]")
			return nil
		}
		return err
	}
	dirLock, err := acquireDataDirLock(cfg.DataDir)
	if err != nil {
		return err
	}
	defer func() { _ = dirLock.Close() }()

	if err := ensureDataContract(cfg.DataDir); err != nil {
		return err
	}
	release, err := loadClientRelease(os.Getenv(clientReleaseEnvironment))
	if err != nil {
		return err
	}
	store, err := newConfigStore(cfg.DataDir)
	if err != nil {
		return err
	}
	hub := newEventHub()
	svc, err := newService(store, release, hub)
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go newEventBridge(svc, hub).run(ctx)
	return newDirectServer(cfg.Token, svc, hub).listenAndServe(ctx, cfg.Port)
}
