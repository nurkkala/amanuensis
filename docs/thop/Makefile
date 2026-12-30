.PHONY: build check open
build:
	python3 build.py
	python3 rollup.py -o thop.html
check: build
	python3 verify.py thop.html
open: check
	open thop.html
