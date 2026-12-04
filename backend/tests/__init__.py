"""Backend test package.

This file makes ``tests`` a regular package so ``from tests.test_x import helper`` resolves to
``backend/tests`` and not to a top-level ``tests`` package that some third-party wheels install into
site-packages (soundisblue has one), which otherwise shadows this folder during collection.
"""
